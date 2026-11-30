import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RelayStore } from '../lib/store.mjs'

test('设备与房间生命周期的最小分享态存取', () => {
    const store = new RelayStore(':memory:')
    try {
        store.upsertDevice({ deviceId: 'd1', name: '甲', seal: 'seal-1', friendCode: 'FRIEND01' })
        assert.equal(store.getDevice('d1').name, '甲')

        store.createRoom({ code: 'ABC234', hostDeviceId: 'd1', passHash: null })
        store.addMember('ABC234', 'd1')
        assert.equal(store.countRooms(), 1)
        assert.equal(store.deviceRoom('d1'), 'ABC234')
        assert.equal(store.memberCount('ABC234'), 1)

        store.setPeerState({
            deviceId: 'd1',
            roomCode: 'ABC234',
            name: '甲',
            seal: 'seal-1',
            titleM: '清心道人',
            titleF: '自在闲人',
            status: 'online',
            deltaM: 5,
            deltaF: 2
        })
        const peers = store.getPeerStates('ABC234')
        assert.equal(peers.length, 1)
        assert.equal(peers[0].delta_m, 5)
        assert.equal(peers[0].title_m, '清心道人')

        store.setShareCard({
            roomCode: 'ABC234',
            deviceId: 'd1',
            name: '甲',
            seal: 'seal-1',
            titleM: '清心道人',
            titleF: '自在闲人',
            verdictText: '今日安康，且行且惜。'
        })
        assert.equal(store.getShareCards('ABC234')[0].verdict_text, '今日安康，且行且惜。')

        store.removeMember('ABC234', 'd1')
        assert.equal(store.memberCount('ABC234'), 0)
        assert.equal(store.getPeerStates('ABC234').length, 0)

        store.dissolveRoom('ABC234')
        assert.equal(store.countRooms(), 0)
    } finally {
        store.close()
    }
})
test('好友关系持久化，重开 store 仍在', () => {
    const dir = mkdtempSync(join(tmpdir(), 'relay-store-'))
    const dbPath = join(dir, 'friend.db')
    let store = new RelayStore(dbPath)
    try {
        store.upsertDevice({ deviceId: 'a', name: '甲', seal: 's1', friendCode: 'AAA234' })
        store.upsertDevice({ deviceId: 'b', name: '乙', seal: 's2', friendCode: 'BBB567' })
        assert.equal(store.findDeviceByFriendCode('bbb567').device_id, 'b')
        assert.equal(store.findDeviceByFriendCode('  bbb567  ').device_id, 'b')
        store.addFriendship('a', 'b')
        assert.deepEqual(store.listFriends('a').sort(), ['b'])
        assert.deepEqual(store.listFriends('b').sort(), ['a'])
    } finally {
        store.close()
    }

    store = new RelayStore(dbPath)
    try {
        assert.deepEqual(store.listFriends('a').sort(), ['b'])
        assert.deepEqual(store.listFriends('b').sort(), ['a'])
        store.removeFriendship('a', 'b')
        assert.deepEqual(store.listFriends('a'), [])
    } finally {
        store.close()
        rmSync(dir, { recursive: true, force: true })
    }
})

test('好友申请去重且拒绝后清除', () => {
    const dir = mkdtempSync(join(tmpdir(), 'relay-store-'))
    const dbPath = join(dir, 'request.db')
    const store = new RelayStore(dbPath)
    try {
        store.upsertDevice({ deviceId: 'a', name: '甲', seal: 's1', friendCode: 'AAA234' })
        store.upsertDevice({ deviceId: 'b', name: '乙', seal: 's2', friendCode: 'BBB567' })
        store.addFriendRequest('a', 'b', 1000)
        store.addFriendRequest('a', 'b', 2000)
        const requests = store.listFriendRequests('b')
        assert.equal(requests.length, 1)
        assert.equal(requests[0].from_device_id, 'a')
        assert.equal(requests[0].name, '甲')
        assert.equal(requests[0].updated_at, 2000)
        assert.equal(store.hasFriendRequest('a', 'b'), true)
        store.removeFriendRequest('a', 'b')
        assert.equal(store.hasFriendRequest('a', 'b'), false)
        assert.equal(store.listFriendRequests('b').length, 0)
    } finally {
        store.close()
        rmSync(dir, { recursive: true, force: true })
    }
})