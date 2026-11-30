import { randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export interface StoredUser {
    uid: string
    username: string
    salt: string
    hash: string
    friendCode: string
    createdAt: string
}

export interface InviteRecord {
    code: string
    createdAt: string
    usedBy: string[]
}

export interface AuthUser {
    uid: string
    username: string
    friendCode: string
}

interface SessionInfo {
    uid: string
    expiresAt: number
}

export type AuthFailCode = 'E_VALIDATION' | 'E_CONFLICT' | 'E_FORBIDDEN' | 'E_UNAUTHORIZED'

export type RegisterOutcome = { ok: true; user: AuthUser } | { ok: false; code: AuthFailCode; message: string }

export type LoginOutcome =
    | { ok: true; user: AuthUser; token: string; expiresAt: number }
    | { ok: false; code: AuthFailCode; message: string }

const USERNAME_RE = /^[A-Za-z0-9_\u4e00-\u9fa5]+$/
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
// 修行号字符集：去掉易混淆的 0/O/1/I
const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const FRIEND_CODE_LENGTH = 6
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const MAX_INVITE_USES = 5
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const

function hashPassword(password: string, saltHex: string): string {
    return scryptSync(password, saltHex, 64, SCRYPT_OPTIONS).toString('hex')
}

function verifyPassword(password: string, saltHex: string, expectedHex: string): boolean {
    const actual = scryptSync(password, saltHex, 64, SCRYPT_OPTIONS)
    let expected: Buffer
    try {
        expected = Buffer.from(expectedHex, 'hex')
    } catch {
        return false
    }
    if (expected.length !== actual.length) return false
    return timingSafeEqual(actual, expected)
}

function validateUsername(name: string): string | null {
    if (name.length < 3 || name.length > 24) return '用户名需为 3–24 个字符'
    if (!USERNAME_RE.test(name)) return '用户名只能包含字母、数字、下划线或中文'
    return null
}

function validatePassword(password: string): string | null {
    if (password.length < 8 || password.length > 72) return '密码需为 8–72 个字符'
    return null
}

function generateInviteCode(): string {
    const bytes = randomBytes(8)
    let code = ''
    for (let i = 0; i < 8; i += 1) {
        code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length]
    }
    return code
}

// 生成唯一修行号：密码学随机取字符，冲突则重试
function generateFriendCode(existing: Set<string>): string {
    for (let attempt = 0; attempt < 100; attempt += 1) {
        let code = ''
        for (let i = 0; i < FRIEND_CODE_LENGTH; i += 1) {
            code += FRIEND_CODE_ALPHABET[randomInt(0, FRIEND_CODE_ALPHABET.length)]
        }
        if (!existing.has(code)) return code
    }
    let fallback = ''
    for (let i = 0; i < FRIEND_CODE_LENGTH; i += 1) {
        fallback += FRIEND_CODE_ALPHABET[randomInt(0, FRIEND_CODE_ALPHABET.length)]
    }
    return fallback
}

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

export class AuthService {
    private users: StoredUser[] = []
    private invites: InviteRecord[] = []
    private readonly sessions = new Map<string, SessionInfo>()
    private queue: Promise<unknown> = Promise.resolve()
    private initialized = false

    constructor(
        private readonly dataDir: string,
        private readonly inviteCodes: string[]
    ) { }

    get usersFile(): string {
        return join(this.dataDir, 'users.json')
    }

    get invitesFile(): string {
        return join(this.dataDir, 'invites.json')
    }

    private runExclusive<T>(fn: () => Promise<T>): Promise<T> {
        const result = this.queue.then(() => fn())
        this.queue = result.then(() => undefined, () => undefined)
        return result
    }

    async init(): Promise<{ generatedInvite?: string }> {
        if (this.initialized) return {}
        await mkdir(this.dataDir, { recursive: true })
        const users = await readJsonArray<StoredUser>(this.usersFile)
        this.users = users.filter((item) => item && typeof item.uid === 'string' && typeof item.username === 'string' && typeof item.salt === 'string' && typeof item.hash === 'string')
        // 旧用户缺少修行号时补生成并原子写回
        const usedCodes = new Set(this.users.map((item) => item.friendCode).filter((code): code is string => typeof code === 'string' && code.length > 0))
        let usersChanged = false
        for (const user of this.users) {
            if (!user.friendCode) {
                user.friendCode = generateFriendCode(usedCodes)
                usedCodes.add(user.friendCode)
                usersChanged = true
            }
        }
        if (usersChanged) await writeJsonAtomic(this.usersFile, this.users)
        const invites = await readJsonArray<InviteRecord>(this.invitesFile)
        this.invites = invites
            .filter((item) => item && typeof item.code === 'string' && Array.isArray(item.usedBy))
            .map((item) => ({ code: item.code, createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(), usedBy: item.usedBy.filter((uid) => typeof uid === 'string') }))
        this.initialized = true
        const configured = this.inviteCodes.map((code) => code.trim().toUpperCase()).filter((code) => code.length > 0)
        if (configured.length > 0) {
            let changed = false
            for (const code of configured) {
                if (!this.invites.some((item) => item.code === code)) {
                    this.invites.push({ code, createdAt: new Date().toISOString(), usedBy: [] })
                    changed = true
                }
            }
            if (changed) await writeJsonAtomic(this.invitesFile, this.invites)
            return {}
        }
        if (this.invites.length === 0) {
            const code = generateInviteCode()
            this.invites.push({ code, createdAt: new Date().toISOString(), usedBy: [] })
            await writeJsonAtomic(this.invitesFile, this.invites)
            return { generatedInvite: code }
        }
        return {}
    }

    async register(inviteCode: string, username: string, password: string): Promise<RegisterOutcome> {
        return this.runExclusive(async () => {
            const code = String(inviteCode ?? '').trim().toUpperCase()
            if (!code) return { ok: false, code: 'E_VALIDATION', message: '请输入邀请码' }
            const invite = this.invites.find((item) => item.code === code)
            if (!invite) return { ok: false, code: 'E_FORBIDDEN', message: '邀请码无效' }
            if (invite.usedBy.length >= MAX_INVITE_USES) return { ok: false, code: 'E_FORBIDDEN', message: '该邀请码可用名额已用完' }
            const name = String(username ?? '').trim()
            const pwd = String(password ?? '')
            const nameError = validateUsername(name)
            if (nameError) return { ok: false, code: 'E_VALIDATION', message: nameError }
            const pwdError = validatePassword(pwd)
            if (pwdError) return { ok: false, code: 'E_VALIDATION', message: pwdError }
            if (this.users.some((item) => item.username.toLowerCase() === name.toLowerCase())) {
                return { ok: false, code: 'E_CONFLICT', message: '用户名已被占用' }
            }
            const uid = randomUUID()
            const salt = randomBytes(16).toString('hex')
            const hash = hashPassword(pwd, salt)
            const friendCode = generateFriendCode(new Set(this.users.map((item) => item.friendCode).filter((code) => typeof code === 'string' && code.length > 0)))
            const user: StoredUser = { uid, username: name, salt, hash, friendCode, createdAt: new Date().toISOString() }
            this.users.push(user)
            invite.usedBy.push(uid)
            await writeJsonAtomic(this.usersFile, this.users)
            await writeJsonAtomic(this.invitesFile, this.invites)
            return { ok: true, user: { uid, username: name, friendCode } }
        })
    }

    issueSession(uid: string): { token: string; expiresAt: number } {
        const token = randomBytes(32).toString('hex')
        const expiresAt = Date.now() + SESSION_TTL_MS
        this.sessions.set(token, { uid, expiresAt })
        return { token, expiresAt }
    }

    async login(username: string, password: string): Promise<LoginOutcome> {
        return this.runExclusive(async () => {
            const name = String(username ?? '').trim()
            const pwd = String(password ?? '')
            const user = this.users.find((item) => item.username.toLowerCase() === name.toLowerCase())
            if (!user) return { ok: false, code: 'E_UNAUTHORIZED', message: '用户名或密码不正确' }
            if (!verifyPassword(pwd, user.salt, user.hash)) return { ok: false, code: 'E_UNAUTHORIZED', message: '用户名或密码不正确' }
            const session = this.issueSession(user.uid)
            return { ok: true, user: { uid: user.uid, username: user.username, friendCode: user.friendCode }, token: session.token, expiresAt: session.expiresAt }
        })
    }

    logout(token: string | null): void {
        if (token) this.sessions.delete(token)
    }

    sessionOf(token: string | null): AuthUser | null {
        if (!token) return null
        const session = this.sessions.get(token)
        if (!session) return null
        if (session.expiresAt <= Date.now()) {
            this.sessions.delete(token)
            return null
        }
        const user = this.users.find((item) => item.uid === session.uid)
        if (!user) {
            this.sessions.delete(token)
            return null
        }
        return { uid: user.uid, username: user.username, friendCode: user.friendCode }
    }

    getUser(uid: string): AuthUser | null {
        const user = this.users.find((item) => item.uid === uid)
        if (!user) return null
        return { uid: user.uid, username: user.username, friendCode: user.friendCode }
    }

    userCount(): number {
        return this.users.length
    }
}