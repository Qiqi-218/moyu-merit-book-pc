import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    envelopeError,
    peerStateError,
    generateRoomCode,
    computeBoard,
    roomJoinError,
    roomCreateError,
    isValidRoomCode
} from '../lib/protocol.mjs'

function envelope(type, payload) {
    return JSON.stringify({ v: 1, type, ts: Date.now(), seq: 1, payload })
}

test('合法信封通过校验', () => {
    assert.equal(envelopeError(envelope('ping', {})), null)
    assert.equal(envelopeError(envelope('peer-state', { deviceId: 'd1' })), null)
})

test('非法 JSON / 未知类型 / 超大消息被拒', () => {
    assert.equal(envelopeError('{bad json'), 'MESSAGE_INVALID_JSON')
    assert.equal(envelopeError(envelope('hack-type', {})), 'MESSAGE_UNKNOWN_TYPE')
    const big = JSON.stringify({ v: 1, type: 'ping', ts: 1, seq: 1, payload: { x: 'a'.repeat(5000) } })
    assert.equal(envelopeError(big), 'MESSAGE_TOO_LARGE')
    assert.equal(envelopeError(JSON.stringify({ v: 1, type: 'ping', payload: {} })), 'MESSAGE_INVALID_TS')
})

test('peer-state 仅接受可分享字段', () => {
    assert.equal(peerStateError({ deviceId: 'd1', name: '甲', status: 'focus', deltaM: 3, deltaF: 1 }), null)
    assert.equal(peerStateError({ deviceId: 'd1', name: '甲', status: 'offline', deltaM: 0, deltaF: 0 }), null)
    assert.equal(peerStateError({ deviceId: 'd1', name: '甲', status: 'online', deltaM: 0, deltaF: 0, content: '秘密' }), 'PEER_STATE_FORBIDDEN_FIELD')
    assert.equal(peerStateError({ deviceId: 'd1', name: '甲', status: 'online', deltaM: 0, deltaF: 0, foo: 1 }), 'PEER_STATE_UNKNOWN_FIELD')
    assert.equal(peerStateError({ deviceId: 'd1', name: '甲', status: 'bogus', deltaM: 0, deltaF: 0 }), 'PEER_STATE_STATUS')
    assert.equal(peerStateError({ deviceId: 'd1', name: '甲', status: 'online', deltaM: -1, deltaF: 0 }), 'PEER_STATE_DELTA')
})

test('房间码生成合法且可校验', () => {
    const code = generateRoomCode(() => 0.5)
    assert.match(code, /^[A-Z0-9]{6}$/)
    assert.equal(isValidRoomCode(code), true)
    assert.equal(isValidRoomCode('bad'), false)
    assert.equal(isValidRoomCode('ABCDEFG'), true)
})

test('榜单按正念优先、逍遥次之排序', () => {
    const rows = computeBoard([
        { deviceId: 'a', name: 'A', deltaM: 1, deltaF: 9 },
        { deviceId: 'b', name: 'B', deltaM: 5, deltaF: 2 },
        { deviceId: 'c', name: 'C', deltaM: 5, deltaF: 4 }
    ])
    assert.equal(rows[0].deviceId, 'c')
    assert.equal(rows[1].deviceId, 'b')
    assert.equal(rows[2].deviceId, 'a')
})

test('加入房间与建房参数校验', () => {
    assert.equal(roomJoinError({ roomCode: 'ABC234' }), null)
    assert.equal(roomJoinError({ roomCode: 'bad' }), 'ROOM_CODE_INVALID')
    assert.equal(roomJoinError({ roomCode: 'ABC234', passphrase: 123 }), 'ROOM_PASSPHRASE_INVALID')
    assert.equal(roomCreateError({}), null)
    assert.equal(roomCreateError({ passphrase: 'x'.repeat(65) }), 'ROOM_PASSPHRASE_INVALID')
})