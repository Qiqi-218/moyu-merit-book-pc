import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { OnlineClient } from '../onlineClient'

const PORT = 18083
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

describe('房间互动：聊天/公告/踢人/转让', () => {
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

    it('聊天、公告、转让房主、踢人全流程', async () => {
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
        console.log('[ROOM-E2E] 建房与加入 OK')

        const chatAtGuest = waitFor(guest.messages, (m) => m.type === 'chat' && m.payload.deviceId === 'h')
        host.client.send('chat', { text: '道友你好' })
        expect((await chatAtGuest).payload.text).toBe('道友你好')
        console.log('[ROOM-E2E] 房内聊天 OK')

        const announceAtGuest = waitFor(guest.messages, (m) => m.type === 'announce' && m.payload.text === '今晚一起专注')
        host.client.send('announce', { text: '今晚一起专注' })
        await announceAtGuest
        console.log('[ROOM-E2E] 房主公告 OK')

        const hostChanged = waitFor(guest.messages, (m) => m.type === 'host-changed' && m.payload.hostDeviceId === 'g')
        host.client.send('transfer-host', { deviceId: 'g' })
        await hostChanged
        console.log('[ROOM-E2E] 转让房主 OK')

        // 现在 guest 是房主，踢掉 h
        const kickedAtHost = waitFor(host.messages, (m) => m.type === 'kicked')
        guest.client.send('kick', { deviceId: 'h' })
        await kickedAtHost
        console.log('[ROOM-E2E] 房主踢人 OK')

        host.client.disconnect()
        guest.client.disconnect()
    }, 25000)
})