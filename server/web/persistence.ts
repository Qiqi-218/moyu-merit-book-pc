// 服务端持久化抽象层：有 RDS/Redis 则使用，否则回退到现有 JSON/内存实现。
// 所有实现共享同一套接口，便于 auth/http/runtime 依赖注入，且无配置时行为与原先完全一致。

import { randomBytes, randomInt } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
// 仅类型导入：编译后被擦除，运行时不会加载这两个模块。
// 真正加载在 createPersistence 中按配置动态 import，未配置时不加载、缺少依赖也不影响启动。
import type { Pool, RowDataPacket } from 'mysql2/promise'
import type Redis from 'ioredis'
import type { InviteRecord, StoredUser } from './auth'

export type { StoredUser, InviteRecord }

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const FRIEND_CODE_LENGTH = 6

export function generateInviteCode(): string {
    const bytes = randomBytes(8)
    let code = ''
    for (let i = 0; i < 8; i += 1) code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length]
    return code
}

// 生成唯一修行号：密码学随机取字符，冲突则重试
export function generateFriendCode(existing: Set<string>): string {
    for (let attempt = 0; attempt < 100; attempt += 1) {
        let code = ''
        for (let i = 0; i < FRIEND_CODE_LENGTH; i += 1) code += FRIEND_CODE_ALPHABET[randomInt(0, FRIEND_CODE_ALPHABET.length)]
        if (!existing.has(code)) return code
    }
    let fallback = ''
    for (let i = 0; i < FRIEND_CODE_LENGTH; i += 1) fallback += FRIEND_CODE_ALPHABET[randomInt(0, FRIEND_CODE_ALPHABET.length)]
    return fallback
}

export interface UserStore {
    init(): Promise<void>
    findByUsername(username: string): Promise<StoredUser | null>
    findById(uid: string): Promise<StoredUser | null>
    create(user: StoredUser): Promise<void>
    updateFriendCode(uid: string, friendCode: string): Promise<void>
    list(): Promise<StoredUser[]>
    count(): Promise<number>
}

export interface InviteStore {
    init(): Promise<void>
    find(code: string): Promise<InviteRecord | null>
    list(): Promise<InviteRecord[]>
    insert(record: InviteRecord): Promise<void>
    updateUsedBy(code: string, usedBy: string[]): Promise<void>
}

export interface SessionStore {
    set(token: string, uid: string, ttlSec: number): Promise<void>
    get(token: string): Promise<string | null>
    del(token: string): Promise<void>
}

export interface RateLimiter {
    hit(scope: string, id: string, limit: number, windowMs: number): Promise<boolean>
}

export interface BackendsDescription {
    users: 'rds' | 'json'
    invites: 'rds' | 'json'
    sessions: 'redis' | 'memory'
    rate: 'redis' | 'memory'
}

export interface Persistence {
    userStore: UserStore
    inviteStore: InviteStore
    sessionStore: SessionStore
    rateLimiter: RateLimiter
    backends: BackendsDescription
    db: 'ok' | 'degraded'
    close(): Promise<void>
}

// ---------------- JSON 实现（保持原有 users.json / invites.json 语义） ----------------

async function writeJsonAtomic(path: string, data: unknown): Promise<void> {
    await mkdir(dirname(path), { recursive: true })
    const tmp = `${path}.${process.pid}.${Date.now()}.tmp`
    await writeFile(tmp, JSON.stringify(data, null, 2), 'utf8')
    await rename(tmp, path)
}

async function readJsonArray<T>(path: string): Promise<T[]> {
    try {
        const text = await readFile(path, 'utf8')
        const parsed: unknown = JSON.parse(text)
        return Array.isArray(parsed) ? (parsed as T[]) : []
    } catch {
        return []
    }
}

export class JsonUserStore implements UserStore {
    private users: StoredUser[] = []
    private loaded = false
    constructor(private readonly file: string) { }

    async init(): Promise<void> {
        if (this.loaded) return
        await mkdir(dirname(this.file), { recursive: true })
        const users = await readJsonArray<StoredUser>(this.file)
        this.users = users.filter(
            (item) =>
                item &&
                typeof item.uid === 'string' &&
                typeof item.username === 'string' &&
                typeof item.salt === 'string' &&
                typeof item.hash === 'string'
        )
        this.loaded = true
    }

    private ensure(): void {
        if (!this.loaded) throw new Error('用户存储尚未初始化')
    }

    async findByUsername(username: string): Promise<StoredUser | null> {
        this.ensure()
        const lower = username.toLowerCase()
        return this.users.find((item) => item.username.toLowerCase() === lower) ?? null
    }

    async findById(uid: string): Promise<StoredUser | null> {
        this.ensure()
        return this.users.find((item) => item.uid === uid) ?? null
    }

    async create(user: StoredUser): Promise<void> {
        this.ensure()
        this.users.push(user)
        await writeJsonAtomic(this.file, this.users)
    }

    async updateFriendCode(uid: string, friendCode: string): Promise<void> {
        this.ensure()
        const target = this.users.find((item) => item.uid === uid)
        if (!target) return
        target.friendCode = friendCode
        await writeJsonAtomic(this.file, this.users)
    }

    async list(): Promise<StoredUser[]> {
        this.ensure()
        return [...this.users]
    }

    async count(): Promise<number> {
        this.ensure()
        return this.users.length
    }
}

export class JsonInviteStore implements InviteStore {
    private invites: InviteRecord[] = []
    private loaded = false
    constructor(private readonly file: string) { }

    async init(): Promise<void> {
        if (this.loaded) return
        await mkdir(dirname(this.file), { recursive: true })
        const invites = await readJsonArray<InviteRecord>(this.file)
        this.invites = invites
            .filter((item) => item && typeof item.code === 'string' && Array.isArray(item.usedBy))
            .map((item) => ({
                code: item.code,
                createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
                usedBy: item.usedBy.filter((uid) => typeof uid === 'string')
            }))
        this.loaded = true
    }

    private ensure(): void {
        if (!this.loaded) throw new Error('邀请码存储尚未初始化')
    }

    async find(code: string): Promise<InviteRecord | null> {
        this.ensure()
        return this.invites.find((item) => item.code === code) ?? null
    }

    async list(): Promise<InviteRecord[]> {
        this.ensure()
        return [...this.invites]
    }

    async insert(record: InviteRecord): Promise<void> {
        this.ensure()
        this.invites.push({ code: record.code, createdAt: record.createdAt, usedBy: [...record.usedBy] })
        await writeJsonAtomic(this.file, this.invites)
    }

    async updateUsedBy(code: string, usedBy: string[]): Promise<void> {
        this.ensure()
        const target = this.invites.find((item) => item.code === code)
        if (!target) return
        target.usedBy = [...usedBy]
        await writeJsonAtomic(this.file, this.invites)
    }
}

// ---------------- 内存会话 / 限流（原有实现） ----------------

interface MemorySession {
    uid: string
    expiresAt: number
}

export class MemorySessionStore implements SessionStore {
    private readonly map = new Map<string, MemorySession>()

    async set(token: string, uid: string, ttlSec: number): Promise<void> {
        this.map.set(token, { uid, expiresAt: Date.now() + ttlSec * 1000 })
    }

    async get(token: string): Promise<string | null> {
        const session = this.map.get(token)
        if (!session) return null
        if (session.expiresAt <= Date.now()) {
            this.map.delete(token)
            return null
        }
        return session.uid
    }

    async del(token: string): Promise<void> {
        this.map.delete(token)
    }
}

export class MemoryRateLimiter implements RateLimiter {
    private readonly buckets = new Map<string, { count: number; resetAt: number }>()

    async hit(scope: string, id: string, limit: number, windowMs: number): Promise<boolean> {
        const now = Date.now()
        const key = `${scope}:${id}`
        let bucket = this.buckets.get(key)
        if (!bucket || bucket.resetAt <= now) {
            bucket = { count: 0, resetAt: now + windowMs }
            this.buckets.set(key, bucket)
        }
        bucket.count += 1
        return bucket.count <= limit
    }
}

// ---------------- RDS（MySQL）实现 ----------------

interface UserRow extends RowDataPacket {
    uid: string
    username: string
    salt: string
    hash: string
    friend_code: string
    created_at: string
}

interface InviteRow extends RowDataPacket {
    code: string
    created_at: string
    used_by: unknown
}

function toUser(row: UserRow): StoredUser {
    return { uid: row.uid, username: row.username, salt: row.salt, hash: row.hash, friendCode: row.friend_code, createdAt: row.created_at }
}

function toUsedBy(value: unknown): string[] {
    let data = value
    if (typeof data === 'string') {
        try {
            data = JSON.parse(data)
        } catch {
            data = []
        }
    }
    return Array.isArray(data) ? data.filter((uid): uid is string => typeof uid === 'string') : []
}

export class RdsUserStore implements UserStore {
    constructor(private readonly pool: Pool) { }

    async init(): Promise<void> {
        /* 表结构由 createPersistence 在建立连接后统一确保 */
    }

    async findByUsername(username: string): Promise<StoredUser | null> {
        const [rows] = await this.pool.query<UserRow[]>(
            'SELECT uid, username, salt, hash, friend_code, created_at FROM moyu_users WHERE LOWER(username) = LOWER(?) LIMIT 1',
            [username]
        )
        return rows[0] ? toUser(rows[0]) : null
    }

    async findById(uid: string): Promise<StoredUser | null> {
        const [rows] = await this.pool.query<UserRow[]>(
            'SELECT uid, username, salt, hash, friend_code, created_at FROM moyu_users WHERE uid = ? LIMIT 1',
            [uid]
        )
        return rows[0] ? toUser(rows[0]) : null
    }

    async create(user: StoredUser): Promise<void> {
        await this.pool.query(
            'INSERT INTO moyu_users (uid, username, salt, hash, friend_code, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [user.uid, user.username, user.salt, user.hash, user.friendCode, user.createdAt]
        )
    }

    async updateFriendCode(uid: string, friendCode: string): Promise<void> {
        await this.pool.query('UPDATE moyu_users SET friend_code = ? WHERE uid = ?', [friendCode, uid])
    }

    async list(): Promise<StoredUser[]> {
        const [rows] = await this.pool.query<UserRow[]>('SELECT uid, username, salt, hash, friend_code, created_at FROM moyu_users')
        return rows.map(toUser)
    }

    async count(): Promise<number> {
        const [rows] = await this.pool.query<RowDataPacket[]>('SELECT COUNT(*) AS c FROM moyu_users')
        const first = rows[0] as { c?: number } | undefined
        return Number(first?.c ?? 0)
    }
}

export class RdsInviteStore implements InviteStore {
    constructor(private readonly pool: Pool) { }

    async init(): Promise<void> {
        /* 表结构由 createPersistence 统一确保 */
    }

    async find(code: string): Promise<InviteRecord | null> {
        const [rows] = await this.pool.query<InviteRow[]>('SELECT code, created_at, used_by FROM moyu_invites WHERE code = ? LIMIT 1', [code])
        const row = rows[0]
        return row ? { code: row.code, createdAt: row.created_at, usedBy: toUsedBy(row.used_by) } : null
    }

    async list(): Promise<InviteRecord[]> {
        const [rows] = await this.pool.query<InviteRow[]>('SELECT code, created_at, used_by FROM moyu_invites')
        return rows.map((row) => ({ code: row.code, createdAt: row.created_at, usedBy: toUsedBy(row.used_by) }))
    }

    async insert(record: InviteRecord): Promise<void> {
        await this.pool.query('INSERT INTO moyu_invites (code, created_at, used_by) VALUES (?, ?, ?)', [
            record.code,
            record.createdAt,
            JSON.stringify(record.usedBy)
        ])
    }

    async updateUsedBy(code: string, usedBy: string[]): Promise<void> {
        await this.pool.query('UPDATE moyu_invites SET used_by = ? WHERE code = ?', [JSON.stringify(usedBy), code])
    }
}

async function ensureRdsSchema(pool: Pool): Promise<void> {
    await pool.query(
        'CREATE TABLE IF NOT EXISTS moyu_users (' +
        'uid varchar(64) NOT NULL PRIMARY KEY, ' +
        'username varchar(64) NOT NULL UNIQUE, ' +
        'salt varchar(64) NOT NULL, ' +
        'hash varchar(128) NOT NULL, ' +
        'friend_code varchar(16) NOT NULL UNIQUE, ' +
        'created_at varchar(40) NOT NULL' +
        ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    )
    await pool.query(
        'CREATE TABLE IF NOT EXISTS moyu_invites (' +
        'code varchar(32) NOT NULL PRIMARY KEY, ' +
        'created_at varchar(40) NOT NULL, ' +
        'used_by json NOT NULL' +
        ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    )
}

// ---------------- Redis（DCS）实现 ----------------

const SESSION_KEY_PREFIX = 'moyu:sess:'
const RATE_KEY_PREFIX = 'moyu:rl:'

export class RedisSessionStore implements SessionStore {
    constructor(private readonly redis: Redis) { }

    async set(token: string, uid: string, ttlSec: number): Promise<void> {
        await this.redis.set(SESSION_KEY_PREFIX + token, uid, 'EX', ttlSec)
    }

    async get(token: string): Promise<string | null> {
        return this.redis.get(SESSION_KEY_PREFIX + token)
    }

    async del(token: string): Promise<void> {
        await this.redis.del(SESSION_KEY_PREFIX + token)
    }
}

export class RedisRateLimiter implements RateLimiter {
    constructor(private readonly redis: Redis) { }

    async hit(scope: string, id: string, limit: number, windowMs: number): Promise<boolean> {
        const windowStart = Math.floor(Date.now() / windowMs) * windowMs
        const key = `${RATE_KEY_PREFIX}${scope}:${id}:${windowStart}`
        const count = await this.redis.incr(key)
        if (count === 1) await this.redis.expire(key, Math.ceil(windowMs / 1000))
        return count <= limit
    }
}

// ---------------- 配置读取与工厂 ----------------

function env(name: string): string {
    return (process.env[name] ?? '').trim()
}

export interface RdsConfig {
    host: string
    port: number
    user: string
    password: string
    database: string
}

export interface RedisConfig {
    host: string
    port: number
    password: string
    db: number
}

export function readRdsConfig(): RdsConfig | null {
    const host = env('RDS_HOST')
    if (!host) return null
    const portRaw = Number.parseInt(env('RDS_PORT') || '3306', 10)
    return {
        host,
        port: Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 3306,
        user: env('RDS_USER') || 'root',
        password: process.env.RDS_PASSWORD ?? '',
        database: env('RDS_DATABASE')
    }
}

export function readRedisConfig(): RedisConfig | null {
    const host = env('REDIS_HOST')
    if (!host) return null
    const portRaw = Number.parseInt(env('REDIS_PORT') || '6379', 10)
    const dbRaw = Number.parseInt(env('REDIS_DB') || '0', 10)
    return {
        host,
        port: Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 6379,
        password: process.env.REDIS_PASSWORD ?? '',
        db: Number.isFinite(dbRaw) && dbRaw >= 0 ? dbRaw : 0
    }
}

export interface PersistenceResources {
    dataDir: string
    pool: Pool | null
    redis: Redis | null
}

export function createUserStore(resources: PersistenceResources): UserStore {
    return resources.pool ? new RdsUserStore(resources.pool) : new JsonUserStore(join(resources.dataDir, 'users.json'))
}

export function createInviteStore(resources: PersistenceResources): InviteStore {
    return resources.pool ? new RdsInviteStore(resources.pool) : new JsonInviteStore(join(resources.dataDir, 'invites.json'))
}

export function createSessionStore(resources: PersistenceResources): SessionStore {
    return resources.redis ? new RedisSessionStore(resources.redis) : new MemorySessionStore()
}

export function createRateLimiter(resources: PersistenceResources): RateLimiter {
    return resources.redis ? new RedisRateLimiter(resources.redis) : new MemoryRateLimiter()
}

export function describeBackends(resources: PersistenceResources): BackendsDescription {
    return {
        users: resources.pool ? 'rds' : 'json',
        invites: resources.pool ? 'rds' : 'json',
        sessions: resources.redis ? 'redis' : 'memory',
        rate: resources.redis ? 'redis' : 'memory'
    }
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

export async function createPersistence(opts: { dataDir: string }): Promise<Persistence> {
    const rdsConfig = readRdsConfig()
    const redisConfig = readRedisConfig()
    let degraded = false
    let pool: Pool | null = null
    let redis: Redis | null = null

    if (rdsConfig) {
        try {
            // 仅在配置了 RDS 时才动态加载 mysql2，未配置则完全不加载
            const mysqlModule = (await import('mysql2/promise')) as unknown as {
                default?: { createPool: typeof import('mysql2/promise').createPool }
                createPool?: typeof import('mysql2/promise').createPool
            }
            const createPool = mysqlModule.createPool ?? mysqlModule.default?.createPool
            if (!createPool) throw new Error('mysql2 模块缺少 createPool 导出')
            pool = createPool({
                host: rdsConfig.host,
                port: rdsConfig.port,
                user: rdsConfig.user,
                password: rdsConfig.password,
                database: rdsConfig.database,
                connectionLimit: 10,
                waitForConnections: true,
                connectTimeout: 5000,
                charset: 'utf8mb4'
            })
            await pool.query('SELECT 1')
            await ensureRdsSchema(pool)
            console.log(JSON.stringify({ event: 'backend_rds_ok', host: rdsConfig.host, database: rdsConfig.database }))
        } catch (error) {
            degraded = true
            console.error(JSON.stringify({ event: 'backend_rds_fallback', message: `RDS 初始化失败，已回退 JSON：${errorMessage(error)}` }))
            try {
                await pool?.end()
            } catch {
                /* 忽略关闭异常 */
            }
            pool = null
        }
    }

    if (redisConfig) {
        try {
            // 仅在配置了 Redis 时才动态加载 ioredis，未配置则完全不加载
            const redisModule = (await import('ioredis')) as unknown as {
                default?: new (options: Record<string, unknown>) => Redis
            }
            const RedisCtor = redisModule.default
            if (!RedisCtor) throw new Error('ioredis 模块缺少默认导出')
            const client = new RedisCtor({
                host: redisConfig.host,
                port: redisConfig.port,
                password: redisConfig.password || undefined,
                db: redisConfig.db,
                connectTimeout: 5000,
                maxRetriesPerRequest: 1,
                enableOfflineQueue: false,
                retryStrategy: () => null,
                lazyConnect: false
            })
            client.on('error', () => {
                /* 连接错误在 ping 时统一处理，避免进程因未捕获 error 事件退出 */
            })
            await client.ping()
            redis = client
            console.log(JSON.stringify({ event: 'backend_redis_ok', host: redisConfig.host, db: redisConfig.db }))
        } catch (error) {
            degraded = true
            console.error(JSON.stringify({ event: 'backend_redis_fallback', message: `Redis 初始化失败，已回退内存：${errorMessage(error)}` }))
            redis = null
        }
    }

    const resources: PersistenceResources = { dataDir: opts.dataDir, pool, redis }
    const backends = describeBackends(resources)

    return {
        userStore: createUserStore(resources),
        inviteStore: createInviteStore(resources),
        sessionStore: createSessionStore(resources),
        rateLimiter: createRateLimiter(resources),
        backends,
        db: degraded ? 'degraded' : 'ok',
        async close(): Promise<void> {
            if (pool) {
                try {
                    await pool.end()
                } catch {
                    /* 忽略 */
                }
            }
            if (redis) {
                try {
                    await redis.quit()
                } catch {
                    try {
                        redis.disconnect()
                    } catch {
                        /* 忽略 */
                    }
                }
            }
        }
    }
}