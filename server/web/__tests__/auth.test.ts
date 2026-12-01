import { describe, it, expect } from 'vitest'
import { AuthService } from '../auth'
import type { InviteRecord, StoredUser } from '../auth'
import type { InviteStore, SessionStore, UserStore } from '../persistence'

class FakeUserStore implements UserStore {
    users: StoredUser[] = []
    friendCodeDupTimes = 0
    throwUsernameOnCreate = false
    private seq = 0

    async init(): Promise<void> { }
    async findByUsername(username: string): Promise<StoredUser | null> {
        return this.users.find((item) => item.username.toLowerCase() === username.toLowerCase()) ?? null
    }
    async findById(uid: string): Promise<StoredUser | null> {
        return this.users.find((item) => item.uid === uid) ?? null
    }
    async create(user: StoredUser): Promise<void> {
        if (this.throwUsernameOnCreate) {
            const error = new Error("Duplicate entry 'x' for key 'moyu_users.username'") as Error & { code?: string }
            error.code = 'ER_DUP_ENTRY'
            throw error
        }
        if (this.friendCodeDupTimes > 0) {
            this.friendCodeDupTimes -= 1
            const error = new Error("Duplicate entry 'x' for key 'moyu_users.friend_code'") as Error & { code?: string }
            error.code = 'ER_DUP_ENTRY'
            throw error
        }
        this.seq += 1
        this.users.push({ ...user })
    }
    async updateFriendCode(uid: string, friendCode: string): Promise<void> {
        const target = this.users.find((item) => item.uid === uid)
        if (target) target.friendCode = friendCode
    }
    async list(): Promise<StoredUser[]> { return [...this.users] }
    async count(): Promise<number> { return this.users.length }
}

class FakeInviteStore implements InviteStore {
    records: InviteRecord[] = [{ code: 'CODE1', createdAt: '2026-01-01', usedBy: [] }]
    async init(): Promise<void> { }
    async find(code: string): Promise<InviteRecord | null> { return this.records.find((item) => item.code === code) ?? null }
    async list(): Promise<InviteRecord[]> { return this.records.map((item) => ({ ...item })) }
    async insert(record: InviteRecord): Promise<void> { this.records.push({ ...record, usedBy: [...record.usedBy] }) }
    async updateUsedBy(code: string, usedBy: string[]): Promise<void> {
        const target = this.records.find((item) => item.code === code)
        if (target) target.usedBy = [...usedBy]
    }
}

class FakeSessionStore implements SessionStore {
    readonly map = new Map<string, string>()
    async set(token: string, uid: string): Promise<void> { this.map.set(token, uid) }
    async get(token: string): Promise<string | null> { return this.map.get(token) ?? null }
    async del(token: string): Promise<void> { this.map.delete(token) }
}

function makeAuth(userStore: FakeUserStore): AuthService {
    return new AuthService(['CODE1'], { userStore, inviteStore: new FakeInviteStore(), sessionStore: new FakeSessionStore() })
}

describe('AuthService.register 唯一键冲突处理', () => {
    it('用户名已存在（预检查）→ E_CONFLICT', async () => {
        const users = new FakeUserStore()
        users.users.push({ uid: 'u1', username: 'alice', salt: 's', hash: 'h', friendCode: 'AAAAAA', createdAt: '2026-01-01' })
        const outcome = await makeAuth(users).register('CODE1', 'alice', 'passw0rd123')
        expect(outcome.ok).toBe(false)
        if (!outcome.ok) expect(outcome.code).toBe('E_CONFLICT')
    })

    it('创建时用户名唯一冲突（并发竞态）→ E_CONFLICT', async () => {
        const users = new FakeUserStore()
        users.throwUsernameOnCreate = true
        const outcome = await makeAuth(users).register('CODE1', 'bobby', 'passw0rd123')
        expect(outcome.ok).toBe(false)
        if (!outcome.ok) expect(outcome.code).toBe('E_CONFLICT')
    })

    it('好友码冲突一次后重试成功', async () => {
        const users = new FakeUserStore()
        users.friendCodeDupTimes = 1
        const outcome = await makeAuth(users).register('CODE1', 'carol', 'passw0rd123')
        expect(outcome.ok).toBe(true)
        expect(users.users.length).toBe(1)
        if (outcome.ok) expect(outcome.user.friendCode.length).toBe(6)
    })

    it('好友码连续冲突 3 次 → E_INTERNAL（不抛异常）', async () => {
        const users = new FakeUserStore()
        users.friendCodeDupTimes = 3
        const outcome = await makeAuth(users).register('CODE1', 'dave', 'passw0rd123')
        expect(outcome.ok).toBe(false)
        if (!outcome.ok) expect(outcome.code).toBe('E_INTERNAL')
        expect(users.users.length).toBe(0)
    })
})