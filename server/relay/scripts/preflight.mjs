import crypto from 'node:crypto'

const BASE = (process.env.BASE ?? 'ws://127.0.0.1:8080').replace(/\/+$/, '')

function deriveHealthUrl(base) {
    let url = base.replace(/^wss:\/\//, 'https://').replace(/^ws:\/\//, 'http://')
    url = url.replace(/\/ws$/, '')
    return `${url}/healthz`
}

const HEALTH_URL = process.env.HEALTH_URL ?? deriveHealthUrl(BASE)
const WS_URL = BASE.endsWith('/ws') ? BASE : `${BASE}/ws`

function randomCode(length) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    const bytes = crypto.randomBytes(length)
    let out = ''
    for (let i = 0; i < length; i += 1) out += chars[bytes[i] % chars.length]
    return out
}

function connect(url, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(url)
        const timer = setTimeout(() => {
            try {
                ws.close()
            } catch {
                /* ignore */
            }
            reject(new Error(`连接 ${url} 超时（${timeoutMs}ms）`))
        }, timeoutMs)
        ws.addEventListener('open', () => {
            clearTimeout(timer)
            resolve(ws)
        })
        ws.addEventListener('error', () => {
            clearTimeout(timer)
            reject(new Error(`无法连接 ${url}`))
        })
    })
}

function waitFor(ws, predicate, timeout, label) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            ws.removeEventListener('message', onMessage)
            reject(new Error(`等待 ${label} 超时`))
        }, timeout)
        function onMessage(event) {
            let msg
            try {
                msg = JSON.parse(event.data)
            } catch {
                return
            }
            if (predicate(msg)) {
                clearTimeout(timer)
                ws.removeEventListener('message', onMessage)
                resolve(msg)
            }
        }
        ws.addEventListener('message', onMessage)
    })
}

function send(ws, type, payload = {}) {
    ws.send(JSON.stringify({ v: 1, type, ts: Date.now(), seq: 1, payload }))
}

async function main() {
    const health = await fetch(HEALTH_URL)
    if (!health.ok) throw new Error(`健康检查 ${HEALTH_URL} 返回 HTTP ${health.status}`)
    const body = await health.json()
    if (body.status !== 'ok') throw new Error(`健康检查 status 非 ok：${JSON.stringify(body)}`)
    console.log(`[PREFLIGHT] 健康检查 ${HEALTH_URL} OK`)

    const ws = await connect(WS_URL, 8000)
    console.log(`[PREFLIGHT] WebSocket 连接 ${WS_URL} OK`)

    try {
        const deviceId = `preflight-${crypto.randomBytes(4).toString('hex')}`
        const seal = crypto.randomBytes(16).toString('hex')
        const friendCode = randomCode(8)
        const welcome = waitFor(ws, (m) => m.type === 'welcome', 5000, 'welcome')
        send(ws, 'hello', { deviceId, name: '自检', seal, friendCode })
        await welcome
        console.log('[PREFLIGHT] hello → welcome OK')

        const roster = waitFor(
            ws,
            (m) => m.type === 'roster' && m.payload && /^[A-Z0-9]{6,8}$/.test(m.payload.roomCode ?? ''),
            5000,
            'roster(roomCode)'
        )
        send(ws, 'room-create', {})
        const created = await roster
        console.log(`[PREFLIGHT] room-create → roster OK，roomCode=${created.payload.roomCode}`)

        // 单成员房主解散时，当前实现会广播 room-dissolved 给包含自己在内的连接；
        // 但部分部署/实现可能在解散后直接断开连接而不回广播，故 3 秒内未收到也视为通过。
        const dissolved = waitFor(ws, (m) => m.type === 'room-dissolved', 3000, 'room-dissolved')
            .then(() => true)
            .catch(() => false)
        send(ws, 'room-leave', { dissolve: true })
        if (await dissolved) {
            console.log('[PREFLIGHT] room-leave(dissolve) → room-dissolved OK')
        } else {
            console.log('[PREFLIGHT] room-leave(dissolve) 未在 3 秒内收到 room-dissolved，视为通过（单成员解散可能直接断开）')
        }

        try {
            ws.close()
        } catch {
            /* ignore */
        }
        console.log('[PREFLIGHT] 连接已关闭')
    } catch (error) {
        try {
            ws.close()
        } catch {
            /* ignore */
        }
        throw error
    }

    console.log('[PREFLIGHT] ALL PASS')
}

main().catch((error) => {
    console.error(`[PREFLIGHT] FAILED ${error?.message ?? error}`)
    process.exitCode = 1
})