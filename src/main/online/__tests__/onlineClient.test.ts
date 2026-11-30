import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { OnlineClient } from '../onlineClient'

const PORT = 18081
const URL = `ws://127.0.0.1:${PORT}`
let server: ChildProcess | null = null

interface Got {
    type: string
    payload: Record<string, unknown>
}

function makeClient(): { client: OnlineClient; messages: Got[]; states: string[] } {
    const messages: Got[] = []
    const states: string[] = []
    const client = new OnlineClient({
        onState: (state) => states.push(state),
        onMessage: (type, payload) => messages.push({ type, payload })
    })
    return { client, messages, states }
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
            /* 等待启动 */
        }
        await new Promise((resolve) => setTimeout(resolve, 200))
    }
    throw new Error('中继服务未就绪')
}

describe('桌面端联机：OnlineClient ×2 经真实中继双端联调', () => {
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

    it('建房→加入→状态互见→榜单→分享→解散 全链路 PASS', async () => {
        const a = makeClient()
        const b = makeClient()
        a.client.connect(URL)
        await new Promise((resolve) => setTimeout(resolve, 300))
        a.client.send('hello', { deviceId: 'dev-a', name: '甲', seal: 'seal-a', friendCode: 'FRIENDAA' })
        await waitFor(a.messages, (m) => m.type === 'welcome')

        b.client.connect(URL)
        await new Promise((resolve) => setTimeout(resolve, 300))
        b.client.send('hello', { deviceId: 'dev-b', name: '乙', seal: 'seal-b', friendCode: 'FRIENDBB' })
        await waitFor(b.messages, (m) => m.type === 'welcome')
        console.log('[ONLINE-E2E] 双端注册 OK')

        a.client.send('room-create', {})
        const rosterA = await waitFor(a.messages, (m) => m.type === 'roster' && Boolean(m.payload.roomCode))
        const roomCode = String(rosterA.payload.roomCode)
        expect(roomCode).toMatch(/^[A-Z0-9]{6,8}$/)
        console.log('[ONLINE-E2E] 建房 OK roomCode=', roomCode)

        b.client.send('room-join', { roomCode })
        await waitFor(a.messages, (m) => m.type === 'roster' && Array.isArray(m.payload.members) && (m.payload.members as unknown[]).length === 2)
        console.log('[ONLINE-E2E] 加入后名单 2 人 OK')

        a.client.send('peer-state', { deviceId: 'dev-a', name: '甲', seal: 'seal-a', titleM: '清心道人', titleF: '自在闲人', status: 'focus', deltaM: 6, deltaF: 2 })
        const peer = await waitFor(b.messages, (m) => m.type === 'peer-state' && m.payload.deviceId === 'dev-a')
        expect(peer.payload.status).toBe('focus')
        expect(peer.payload.titleM).toBe('清心道人')
        const board = await waitFor(b.messages, (m) => m.type === 'board' && Array.isArray(m.payload.rows) && m.payload.rows.length > 0)
        const boardRow = (board.payload.rows as Array<{ deviceId: string; titleM: string }>)[0]
        expect(boardRow.deviceId).toBe('dev-a')
        expect(boardRow.titleM).toBe('清心道人')
        console.log('[ONLINE-E2E] 状态互见与功德榜 OK')

        a.client.send('share-card', { name: '甲', seal: 'seal-a', titleM: null, titleF: null, verdictText: '今日安康，且行且惜。' })
        const share = await waitFor(b.messages, (m) => m.type === 'share-card' && m.payload.deviceId === 'dev-a')
        expect(String(share.payload.verdictText)).toContain('今日安康')
        console.log('[ONLINE-E2E] 判词分享 OK')

        b.client.send('room-leave', {})
        await waitFor(a.messages, (m) => m.type === 'roster' && Array.isArray(m.payload.members) && (m.payload.members as unknown[]).length === 1)
        console.log('[ONLINE-E2E] 成员退房后名单剔除 OK')

        a.client.send('room-leave', { dissolve: true })
        await waitFor(a.messages, (m) => m.type === 'room-dissolved')
        console.log('[ONLINE-E2E] 房主解散 OK')

        a.client.disconnect()
        b.client.disconnect()
        expect(a.states).toContain('connected')
        expect(b.states).toContain('connected')
    }, 20000)
})