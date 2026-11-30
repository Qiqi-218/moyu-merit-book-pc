import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { OnlineClient } from '../onlineClient'

const PORT = 18082
const URL = `ws://127.0.0.1:${PORT}`
let server: ChildProcess | null = null

interface Got {
    type: string
    payload: Record<string, unknown>
}

function makeClient(): { client: OnlineClient; messages: Got[]; states: string[] } {
    const messages: Got[] = []
    const states: string[] = []
    const client = new OnlineClient({ onState: (s) => states.push(s), onMessage: (type, payload) => messages.push({ type, payload }) })
    return { client, messages, states }
}

function waitUntil(check: () => boolean, timeout = 5000): Promise<void> {
    return new Promise((resolve, reject) => {
        const start = Date.now()
        const timer = setInterval(() => {
            if (check()) {
                clearInterval(timer)
                resolve()
            } else if (Date.now() - start > timeout) {
                clearInterval(timer)
                reject(new Error('等待状态超时'))
            }
        }, 25)
    })
}

function waitFor(messages: Got[], predicate: (m: Got) => boolean, timeout = 5000): Promise<Got> {
    return new Promise((resolve, reject) => {
        const start = Date.now()
        const timer = setInterval(() => {
            const found = messages.find(predicate)
            if (found) {
                clearInterval(timer)
                resolve(found)
            } else if (Date.now() - start > timeout) {
                clearInterval(timer)
                reject(new Error('等待消息超时'))
            }
        }, 25)
    })
}

async function healthReady(): Promise<void> {
    for (let i = 0; i < 50; i += 1) {
        try {
            const res = await fetch(`http://127.0.0.1:${PORT}/healthz`)
            if (res.ok) return
        } catch {
            /* wait */
        }
        await new Promise((r) => setTimeout(r, 200))
    }
    throw new Error('中继未就绪')
}

describe('好友系统：互加/列表/邀请', () => {
    beforeAll(async () => {
        server = spawn(process.execPath, ['server/relay/server.mjs'], {
            env: { ...process.env, PORT: String(PORT), DB_PATH: ':memory:', TOKEN_SECRET: 'test-secret' },
            stdio: 'ignore'
        })
        await healthReady()
    }, 20000)

    afterAll(() => {
        if (server) server.kill()
    })

    it('好友码互加、双方列表更新、邀请入房', async () => {
        const a = makeClient()
        const b = makeClient()
        a.client.connect(URL)
        await waitUntil(() => a.states.includes('connected'))
        a.client.send('hello', { deviceId: 'fa', name: '甲', seal: 'sa', friendCode: 'FRIENDAA' })
        await waitFor(a.messages, (m) => m.type === 'welcome')

        b.client.connect(URL)
        await waitUntil(() => b.states.includes('connected'))
        b.client.send('hello', { deviceId: 'fb', name: '乙', seal: 'sb', friendCode: 'FRIENDBB' })
        await waitFor(b.messages, (m) => m.type === 'welcome')
        console.log('[FRIEND-E2E] 双端注册 OK')

        a.client.send('friend-add', { friendCode: 'FRIENDBB' })
        const listA = await waitFor(a.messages, (m) => m.type === 'friend-list' && (m.payload.friends as Array<{ deviceId: string }>).some((f) => f.deviceId === 'fb'))
        expect((listA.payload.friends as Array<{ deviceId: string; name: string }>).find((f) => f.deviceId === 'fb')?.name).toBe('乙')
        await waitFor(b.messages, (m) => m.type === 'friend-list' && (m.payload.friends as Array<{ deviceId: string }>).some((f) => f.deviceId === 'fa'))
        console.log('[FRIEND-E2E] 好友互加与双向列表 OK')

        a.client.send('room-create', {})
        const roster = await waitFor(a.messages, (m) => m.type === 'roster' && Boolean(m.payload.roomCode))
        const roomCode = String(roster.payload.roomCode)

        const inviteAtB = waitFor(b.messages, (m) => m.type === 'friend-invite' && m.payload.roomCode === roomCode)
        a.client.send('friend-invite', { toDeviceId: 'fb', roomCode })
        const invite = await inviteAtB
        expect(invite.payload.fromDeviceId).toBe('fa')
        expect(invite.payload.fromName).toBe('甲')
        console.log('[FRIEND-E2E] 好友邀请入房 OK')

        a.client.disconnect()
        b.client.disconnect()
    }, 25000)
})