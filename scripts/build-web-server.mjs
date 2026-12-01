import { access, copyFile, cp, mkdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = resolve(root, 'out/web-server')
const outFile = resolve(outDir, 'index.mjs')
const nodeModules = resolve(root, 'node_modules')

// mysql2 / ioredis 在 esbuild 内联时会触发 "Dynamic require of buffer is not supported"，
// 故保留为 external：运行时从 node_modules 解析。二者按需动态 import，未配置 RDS/Redis 时不加载，
// 因此未安装它们时，无配置的服务器仍可正常启动。
const SERVER_EXTERNALS = ['mysql2', 'ioredis']

await build({
    entryPoints: [resolve(root, 'server/web/main.ts')],
    outfile: outFile,
    platform: 'node',
    target: 'node18',
    format: 'esm',
    bundle: true,
    sourcemap: false,
    external: SERVER_EXTERNALS,
    alias: {
        '@shared': resolve(root, 'src/shared')
    },
    logLevel: 'info'
})

const rulesSource = resolve(root, 'resources/rules/default-rules.json')
const rulesTargetDir = resolve(outDir, 'resources/rules')
await mkdir(rulesTargetDir, { recursive: true })
await copyFile(rulesSource, resolve(rulesTargetDir, 'default-rules.json'))

// 可选：把 external 的两个包及其运行时依赖复制到 out/web-server/node_modules，
// 以便直接分发 out 目录。未安装这些包时跳过，不影响本地无配置启动（根 node_modules 仍可解析）。
async function packageDependencies(name) {
    try {
        const text = await readFile(join(nodeModules, ...name.split('/'), 'package.json'), 'utf8')
        const parsed = JSON.parse(text)
        return Object.keys(parsed.dependencies ?? {})
    } catch {
        return null
    }
}

async function copyRuntimeDependencies(target = outDir) {
    const dest = resolve(target, 'node_modules')
    const queue = [...SERVER_EXTERNALS]
    const seen = new Set()
    let copied = 0
    while (queue.length > 0) {
        const name = queue.shift()
        if (seen.has(name)) continue
        seen.add(name)
        const src = join(nodeModules, ...name.split('/'))
        try {
            await access(join(src, 'package.json'))
        } catch {
            continue
        }
        const deps = await packageDependencies(name)
        if (deps) for (const dep of deps) if (!seen.has(dep)) queue.push(dep)
        try {
            await cp(src, join(dest, ...name.split('/')), { recursive: true, force: true })
            copied += 1
        } catch {
            /* 单个包复制失败不影响构建 */
        }
    }
    if (copied > 0) {
        console.log(`[build-web-server] 已复制 ${copied} 个运行时依赖到 out/web-server/node_modules（可选）`)
    } else {
        console.log('[build-web-server] 未发现 mysql2/ioredis，已跳过运行时依赖复制（无配置启动不受影响）')
    }
}

await copyRuntimeDependencies()

console.log(`[build-web-server] 完成：${outFile}`)