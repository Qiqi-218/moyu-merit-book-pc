import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { OnlineClient } from '../onlineClient'

const PORT = 18086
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

describe('判词互动：判词墙/互评/共识判词', () => {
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

    it('分享判词上墙、互评点赞、房主定共识', async () => {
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

        const wallAtGuest = waitFor(guest.messages, (m) => m.type === 'verdict-board' && (m.payload.cards as unknown[]).length > 0)
        host.client.send('share-card', { name: '房主', seal: 'sh', titleM: '道人', titleF: '闲人', verdictText: '今日安康，且行且惜。' })
        const wall = await wallAtGuest
        const card = (wall.payload.cards as Array<{ cardId: string; likes: number; verdictText: string }>)[0]
        expect(card.verdictText).toContain('今日安康')
        expect(card.likes).toBe(0)
        console.log('[VERDICT-E2E] 分享判词上墙 OK')

        const liked = waitFor(guest.messages, (m) => m.type === 'verdict-board' && (m.payload.cards as Array<{ cardId: string; likes: number }>).some((c) => c.cardId === card.cardId && c.likes === 1))
        guest.client.send('verdict-like', { cardId: card.cardId })
        await liked
        console.log('[VERDICT-E2E] 互评点赞 OK')

        const consensus = waitFor(guest.messages, (m) => m.type === 'verdict-consensus' && m.payload.cardId === card.cardId)
        host.client.send('verdict-consensus', { cardId: card.cardId })
        await consensus
        console.log('[VERDICT-E2E] 房主定共识判词 OK')

        host.client.disconnect()
        guest.client.disconnect()
    }, 25000)
})