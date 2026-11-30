import { test } from 'node:test'
import assert from 'node:assert/strict'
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