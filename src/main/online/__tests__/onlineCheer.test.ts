import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { OnlineClient } from '../onlineClient'

const PORT = 18085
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

describe('社交激励：点赞/送花/连击/送礼榜', () => {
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

    it('点赞、连击递增、送花与送礼榜', async () => {
        const host = makeClient()
        const guest = makeClient()
        host.client.connect(URL)
        await waitUntil(() => host.states.includes('connected'))
        host.client.send('hello', { deviceId: 'h', name: '房主', seal: 'sh', friendCode: 'HOSTCODE' })
        await waitFor(host.messages, (m) => m.type === 'welcome')
        guest.client.connect(URL)
        await waitUntil(() => guest.states.includes('connected'))
        guest.client.send('hello', { deviceId: 'g', name: '道友', seal: 'sg', friendCode: 'GUESTCDE' })
        await waitFor(guest.messages, (m) => m.type === 'welcome')

        host.client.send('room-create', {})
        const roster = await waitFor(host.messages, (m) => m.type === 'roster' && Boolean(m.payload.roomCode))
        const roomCode = String(roster.payload.roomCode)
        guest.client.send('room-join', { roomCode })
        await waitFor(host.messages, (m) => m.type === 'roster' && (m.payload.members as unknown[]).length === 2)

        const cheer1 = waitFor(guest.messages, (m) => m.type === 'cheer' && m.payload.toDeviceId === 'g')
        host.client.send('cheer', { toDeviceId: 'g', kind: 'like' })
        expect((await cheer1).payload.combo).toBe(1)
        const cheer2 = waitFor(guest.messages, (m) => m.type === 'cheer' && m.payload.toDeviceId === 'g' && m.payload.combo === 2)
        host.client.send('cheer', { toDeviceId: 'g', kind: 'like' })
        await cheer2
        console.log('[CHEER-E2E] 点赞与连击递增 OK')

        const flower = waitFor(guest.messages, (m) => m.type === 'cheer' && m.payload.kind === 'flower')
        host.client.send('cheer', { toDeviceId: 'g', kind: 'flower' })
        await flower
        const board = await waitFor(guest.messages, (m) => m.type === 'cheer-board' && (m.payload.rows as Array<{ deviceId: string; flowers: number }>).some((r) => r.deviceId === 'g' && r.flowers >= 1))
        expect((board.payload.rows as Array<{ deviceId: string; likes: number }>).find((r) => r.deviceId === 'g')?.likes).toBe(2)
        console.log('[CHEER-E2E] 送花与送礼榜 OK')

        host.client.disconnect()
        guest.client.disconnect()
    }, 25000)
})