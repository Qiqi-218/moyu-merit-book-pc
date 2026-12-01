import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import type { InviteStore, SessionStore, UserStore } from './persistence'
import { generateFriendCode, generateInviteCode } from './persistence'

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

export type AuthFailCode = 'E_VALIDATION' | 'E_CONFLICT' | 'E_FORBIDDEN' | 'E_UNAUTHORIZED' | 'E_INTERNAL'

export type RegisterOutcome = { ok: true; user: AuthUser } | { ok: false; code: AuthFailCode; message: string }

export type LoginOutcome =
    | { ok: true; user: AuthUser; token: string; expiresAt: number }
    | { ok: false; code: AuthFailCode; message: string }

export interface AuthStores {
    userStore: UserStore
    inviteStore: InviteStore
    sessionStore: SessionStore
}

const USERNAME_RE = /^[A-Za-z0-9_\u4e00-\u9fa5]+$/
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

function toAuthUser(user: StoredUser): AuthUser {
    return { uid: user.uid, username: user.username, friendCode: user.friendCode }
}

// 判定数据库唯一键冲突类型：用户名 / 好友码 / 其他（如主键）。仅识别 mysql2 的 ER_DUP_ENTRY。
function duplicateKeyOf(error: unknown): 'username' | 'friend_code' | 'other' | null {
    if (!error || typeof error !== 'object') return null
    const code = (error as { code?: unknown }).code
    if (code !== 'ER_DUP_ENTRY') return null
    const message = String((error as { message?: unknown }).message ?? '').toLowerCase()
    if (message.includes('username')) return 'username'
    if (message.includes('friend_code')) return 'friend_code'
    return 'other'
}

export class AuthService {
    private queue: Promise<unknown> = Promise.resolve()

    constructor(
        private readonly inviteCodes: string[],
        private readonly stores: AuthStores
    ) { }

    private runExclusive<T>(fn: () => Promise<T>): Promise<T> {
        const result = this.queue.then(() => fn())
        this.queue = result.then(
            () => undefined,
            () => undefined
        )
        return result
    }

    async init(): Promise<{ generatedInvite?: string }> {
        await this.stores.userStore.init()
        await this.stores.inviteStore.init()

        // 旧用户缺少修行号时补生成
        const users = await this.stores.userStore.list()
        const usedCodes = new Set(users.map((item) => item.friendCode).filter((code): code is string => typeof code === 'string' && code.length > 0))
        for (const user of users) {
            if (!user.friendCode) {
                const code = generateFriendCode(usedCodes)
                usedCodes.add(code)
                await this.stores.userStore.updateFriendCode(user.uid, code)
            }
        }

        const configured = this.inviteCodes.map((code) => code.trim().toUpperCase()).filter((code) => code.length > 0)
        const invites = await this.stores.inviteStore.list()
        if (configured.length > 0) {
            for (const code of configured) {
                if (!invites.some((item) => item.code === code)) {
                    await this.stores.inviteStore.insert({ code, createdAt: new Date().toISOString(), usedBy: [] })
                }
            }
            return {}
        }
        if (invites.length === 0) {
            const code = generateInviteCode()
            await this.stores.inviteStore.insert({ code, createdAt: new Date().toISOString(), usedBy: [] })
            return { generatedInvite: code }
        }
        return {}
    }

    async register(inviteCode: string, username: string, password: string): Promise<RegisterOutcome> {
        return this.runExclusive(async () => {
            const code = String(inviteCode ?? '').trim().toUpperCase()
            if (!code) return { ok: false, code: 'E_VALIDATION', message: '请输入邀请码' }
            const invite = await this.stores.inviteStore.find(code)
            if (!invite) return { ok: false, code: 'E_FORBIDDEN', message: '邀请码无效' }
            if (invite.usedBy.length >= MAX_INVITE_USES) return { ok: false, code: 'E_FORBIDDEN', message: '该邀请码可用名额已用完' }
            const name = String(username ?? '').trim()
            const pwd = String(password ?? '')
            const nameError = validateUsername(name)
            if (nameError) return { ok: false, code: 'E_VALIDATION', message: nameError }
            const pwdError = validatePassword(pwd)
            if (pwdError) return { ok: false, code: 'E_VALIDATION', message: pwdError }
            if (await this.stores.userStore.findByUsername(name)) {
                return { ok: false, code: 'E_CONFLICT', message: '用户名已被占用' }
            }
            const uid = randomUUID()
            const salt = randomBytes(16).toString('hex')
            const hash = hashPassword(pwd, salt)
            let created: StoredUser | null = null
            for (let attempt = 0; attempt < 3; attempt += 1) {
                const users = await this.stores.userStore.list()
                const friendCode = generateFriendCode(new Set(users.map((item) => item.friendCode).filter((value) => typeof value === 'string' && value.length > 0)))
                const candidate: StoredUser = { uid, username: name, salt, hash, friendCode, createdAt: new Date().toISOString() }
                try {
                    await this.stores.userStore.create(candidate)
                    created = candidate
                    break
                } catch (error) {
                    const key = duplicateKeyOf(error)
                    if (key === 'username') {
                        return { ok: false, code: 'E_CONFLICT', message: '用户名已被占用' }
                    }
                    if (key === 'friend_code' || key === 'other') {
                        // 好友码（或其它唯一键）冲突：重新生成后再试
                        continue
                    }
                    return { ok: false, code: 'E_INTERNAL', message: '注册暂时没有完成，请稍后再试' }
                }
            }
            if (!created) {
                return { ok: false, code: 'E_INTERNAL', message: '修行号分配繁忙，请稍后再试' }
            }
            await this.stores.inviteStore.updateUsedBy(code, [...invite.usedBy, uid])
            return { ok: true, user: { uid, username: name, friendCode: created.friendCode } }
        })
    }

    async issueSession(uid: string): Promise<{ token: string; expiresAt: number }> {
        const token = randomBytes(32).toString('hex')
        const expiresAt = Date.now() + SESSION_TTL_MS
        await this.stores.sessionStore.set(token, uid, Math.floor(SESSION_TTL_MS / 1000))
        return { token, expiresAt }
    }

    async login(username: string, password: string): Promise<LoginOutcome> {
        return this.runExclusive(async () => {
            const name = String(username ?? '').trim()
            const pwd = String(password ?? '')
            const user = await this.stores.userStore.findByUsername(name)
            if (!user) return { ok: false, code: 'E_UNAUTHORIZED', message: '用户名或密码不正确' }
            if (!verifyPassword(pwd, user.salt, user.hash)) return { ok: false, code: 'E_UNAUTHORIZED', message: '用户名或密码不正确' }
            const session = await this.issueSession(user.uid)
            return { ok: true, user: toAuthUser(user), token: session.token, expiresAt: session.expiresAt }
        })
    }

    async logout(token: string | null): Promise<void> {
        if (token) await this.stores.sessionStore.del(token)
    }

    async sessionOf(token: string | null): Promise<AuthUser | null> {
        if (!token) return null
        const uid = await this.stores.sessionStore.get(token)
        if (!uid) return null
        const user = await this.stores.userStore.findById(uid)
        if (!user) {
            await this.stores.sessionStore.del(token)
            return null
        }
        return toAuthUser(user)
    }

    async getUser(uid: string): Promise<AuthUser | null> {
        const user = await this.stores.userStore.findById(uid)
        return user ? toAuthUser(user) : null
    }

    async userCount(): Promise<number> {
        return this.stores.userStore.count()
    }
}