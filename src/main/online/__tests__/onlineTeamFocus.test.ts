import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { OnlineClient } from '../onlineClient'

const PORT = 18084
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

describe('组队专注：共享倒计时与组队目标', () => {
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

    it('开始/结束共享专注 + 组队目标', async () => {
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

        const focusStartAtGuest = waitFor(guest.messages, (m) => m.type === 'focus-state' && m.payload.active === true)
        host.client.send('focus-start', { plannedMinutes: 25 })
        const focus = await focusStartAtGuest
        expect(focus.payload.plannedSeconds).toBe(1500)
        expect(focus.payload.byName).toBe('房主')
        console.log('[TEAM-FOCUS-E2E] 开始共享专注 OK')

        const goalAtGuest = waitFor(guest.messages, (m) => m.type === 'team-progress' && m.payload.targetMinutes === 60)
        host.client.send('team-goal', { targetMinutes: 60 })
        await goalAtGuest
        console.log('[TEAM-FOCUS-E2E] 组队目标 OK')

        const stopAtGuest = waitFor(guest.messages, (m) => m.type === 'focus-state' && m.payload.active === false)
        const progressAtGuest = waitFor(guest.messages, (m) => m.type === 'team-progress' && m.payload.targetMinutes === 60)
        host.client.send('focus-stop', {})
        await stopAtGuest
        await progressAtGuest
        console.log('[TEAM-FOCUS-E2E] 结束专注并结算进度 OK')

        host.client.disconnect()
        guest.client.disconnect()
    }, 25000)
})