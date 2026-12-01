// 将现有 JSON 账号/邀请码迁移到 RDS（MySQL）。
// 用法：
//   RDS_HOST=... RDS_USER=... RDS_PASSWORD=... RDS_DATABASE=... WEB_DATA_DIR=./data/web \
//     node server/web/scripts/migrate-to-rds.mjs [--dry-run]
// 说明：用户按 uid upsert，存在则仅更新 friend_code，不覆盖密码；邀请码按 code upsert。
// 绝不打印连接密码。

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import mysql from 'mysql2/promise'

function env(name) {
    return (process.env[name] ?? '').trim()
}

function readJsonArray(text) {
    try {
        const parsed = JSON.parse(text)
        return Array.isArray(parsed) ? parsed : []
    } catch {
        return []
    }
}

async function readFileArray(path) {
    try {
        return readJsonArray(await readFile(path, 'utf8'))
    } catch {
        return []
    }
}

const CREATE_USERS =
    'CREATE TABLE IF NOT EXISTS moyu_users (' +
    'uid varchar(64) NOT NULL PRIMARY KEY, ' +
    'username varchar(64) NOT NULL UNIQUE, ' +
    'salt varchar(64) NOT NULL, ' +
    'hash varchar(128) NOT NULL, ' +
    'friend_code varchar(16) NOT NULL UNIQUE, ' +
    'created_at varchar(40) NOT NULL' +
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'

const CREATE_INVITES =
    'CREATE TABLE IF NOT EXISTS moyu_invites (' +
    'code varchar(32) NOT NULL PRIMARY KEY, ' +
    'created_at varchar(40) NOT NULL, ' +
    'used_by json NOT NULL' +
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'

async function main() {
    const dryRun = process.argv.includes('--dry-run')
    const dataDir = resolve(process.cwd(), env('WEB_DATA_DIR') || './data/web')
    const usersPath = resolve(dataDir, 'users.json')
    const invitesPath = resolve(dataDir, 'invites.json')

    const users = (await readFileArray(usersPath)).filter(
        (item) => item && typeof item.uid === 'string' && typeof item.username === 'string' && typeof item.salt === 'string' && typeof item.hash === 'string'
    )
    const invites = (await readFileArray(invitesPath)).filter((item) => item && typeof item.code === 'string' && Array.isArray(item.usedBy))

    console.log(`[迁移] 数据目录：${dataDir}`)
    console.log(`[迁移] 读取到用户 ${users.length} 条、邀请码 ${invites.length} 条`)

    if (dryRun) {
        console.log(`[迁移] dry-run：将写入用户 ${users.length} 条、邀请码 ${invites.length} 条（未实际写入）`)
        return
    }

    const host = env('RDS_HOST')
    const user = env('RDS_USER')
    const database = env('RDS_DATABASE')
    const password = process.env.RDS_PASSWORD ?? ''
    if (!host || !database) {
        console.error('[迁移] 缺少 RDS_HOST / RDS_DATABASE 环境变量，无法写入。可先用 --dry-run 查看条数。')
        process.exitCode = 1
        return
    }
    const port = Number.parseInt(env('RDS_PORT') || '3306', 10)

    let connection
    try {
        connection = await mysql.createConnection({ host, port, user, password, database, charset: 'utf8mb4', connectTimeout: 8000 })
        await connection.query(CREATE_USERS)
        await connection.query(CREATE_INVITES)
    } catch (error) {
        console.error(`[迁移] 连接或建表未成功：${error instanceof Error ? error.message : String(error)}`)
        process.exitCode = 1
        if (connection) await connection.end().catch(() => { })
        return
    }

    let userOk = 0
    let userFail = 0
    for (const item of users) {
        try {
            await connection.query(
                'INSERT INTO moyu_users (uid, username, salt, hash, friend_code, created_at) VALUES (?, ?, ?, ?, ?, ?) ' +
                'ON DUPLICATE KEY UPDATE friend_code = VALUES(friend_code)',
                [item.uid, item.username, item.salt, item.hash, typeof item.friendCode === 'string' ? item.friendCode : '', typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString()]
            )
            userOk += 1
        } catch {
            userFail += 1
        }
    }

    let inviteOk = 0
    let inviteFail = 0
    for (const item of invites) {
        try {
            await connection.query(
                'INSERT INTO moyu_invites (code, created_at, used_by) VALUES (?, ?, ?) ' +
                'ON DUPLICATE KEY UPDATE used_by = VALUES(used_by), created_at = VALUES(created_at)',
                [item.code, typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(), JSON.stringify(item.usedBy.filter((uid) => typeof uid === 'string'))]
            )
            inviteOk += 1
        } catch {
            inviteFail += 1
        }
    }

    await connection.end().catch(() => { })
    console.log(`[迁移] 用户：成功 ${userOk} 条，跳过/异常 ${userFail} 条（已存在则仅更新 friend_code，不覆盖密码）`)
    console.log(`[迁移] 邀请码：成功 ${inviteOk} 条，跳过/异常 ${inviteFail} 条`)
    if (userFail > 0 || inviteFail > 0) process.exitCode = 1
}

main().catch((error) => {
    console.error(`[迁移] 未预期异常：${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
})