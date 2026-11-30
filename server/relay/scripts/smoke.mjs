import assert from 'node:assert/strict'

const BASE = process.env.BASE ?? 'ws://127.0.0.1:18080'
const HEALTH = BASE.replace(/^ws/, 'http').replace(/\/ws$/, '') + '/healthz'

function connect() {
    return new WebSocket(`${BASE}/ws`)
}

function waitFor(ws, predicate, timeout = 4000) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('等待消息超时')), timeout)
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

function open(ws) {
    return new Promise((resolve, reject) => {
        ws.addEventListener('open', () => resolve())
        ws.addEventListener('error', () => reject(new Error('连接失败')))
    })
}

function send(ws, type, payload = {}) {
    ws.send(JSON.stringify({ v: 1, type, ts: Date.now(), seq: 1, payload }))
}

async function main() {
    const health = await fetch(HEALTH)
    const healthBody = await health.json()
    assert.equal(health.ok, true)
    assert.equal(healthBody.status, 'ok')
    console.log('[SMOKE] /healthz OK', JSON.stringify(healthBody))

    const a = connect()
    await open(a)
    send(a, 'hello', { deviceId: 'dev-a', name: '甲', seal: 'seal-a', friendCode: 'FRIENDAA' })
    await waitFor(a, (m) => m.type === 'welcome')
    console.log('[SMOKE] 客户端A 注册成功')

    const b = connect()
    await open(b)
    send(b, 'hello', { deviceId: 'dev-b', name: '乙', seal: 'seal-b', friendCode: 'FRIENDBB' })
    await waitFor(b, (m) => m.type === 'welcome')
    console.log('[SMOKE] 客户端B 注册成功')

    const rosterA = waitFor(a, (m) => m.type === 'roster' && m.payload.roomCode)
    send(a, 'room-create', {})
    const created = await rosterA
    const roomCode = created.payload.roomCode
    assert.match(roomCode, /^[A-Z0-9]{6,8}$/)
    console.log('[SMOKE] 建房成功 roomCode=', roomCode)

    const rosterJoinA = waitFor(a, (m) => m.type === 'roster' && m.payload.members.length === 2)
    send(b, 'room-join', { roomCode })
    await waitFor(b, (m) => m.type === 'roster' && m.payload.members.length === 2)
    await rosterJoinA
    console.log('[SMOKE] B 加入后，A 侧名单已更新为 2 人')

    const peerStateAtB = waitFor(b, (m) => m.type === 'peer-state' && m.payload.deviceId === 'dev-a')
    const boardAtB = waitFor(b, (m) => m.type === 'board' && m.payload.rows.some((r) => r.deviceId === 'dev-a'))
    send(a, 'peer-state', { deviceId: 'dev-a', name: '甲', seal: 'seal-a', titleM: '清心道人', titleF: '自在闲人', status: 'focus', deltaM: 6, deltaF: 2 })
    const peer = await peerStateAtB
    assert.equal(peer.payload.status, 'focus')
    const board = await boardAtB
    assert.equal(board.payload.rows[0].deviceId, 'dev-a')
    console.log('[SMOKE] 状态互见与功德榜 OK，榜首位=', board.payload.rows[0].name)

    const shareAtB = waitFor(b, (m) => m.type === 'share-card' && m.payload.deviceId === 'dev-a')
    send(a, 'share-card', { name: '甲', seal: 'seal-a', titleM: '清心道人', titleF: '自在闲人', verdictText: '今日安康，且行且惜。' })
    await shareAtB
    console.log('[SMOKE] 判词分享 OK')

    const dissolvedAtB = waitFor(b, (m) => m.type === 'room-dissolved')
    send(a, 'room-leave', { dissolve: true })
    await dissolvedAtB
    console.log('[SMOKE] 房主解散，全体收到解散通知 OK')

    a.close()
    b.close()
    await new Promise((resolve) => setTimeout(resolve, 150))
    console.log('[SMOKE] 全链路 PASS')
}

main().then(() => {
    process.exitCode = 0
}).catch((error) => {
    console.error('[SMOKE] FAILED', error?.message ?? error)
    process.exitCode = 1
})