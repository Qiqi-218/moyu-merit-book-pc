import { describe, it, expect } from 'vitest'
import { sanitizeMember, sanitizeCard } from '../onlineService'

describe('联机进站报文逐字段白名单', () => {
    it('peer-state 只保留白名单字段，丢弃多余字段', () => {
        const member = sanitizeMember({ deviceId: 'd1', name: '甲', status: 'focus', deltaM: 3, deltaF: 1, content: '秘密', ledgerEntries: [1], foo: 1 })
        expect(member).not.toBeNull()
        expect(member?.status).toBe('focus')
        expect(Object.keys(member ?? {}).sort()).toEqual(['deltaF', 'deltaM', 'deviceId', 'name', 'seal', 'status', 'titleF', 'titleM'].sort())
        expect(member).not.toHaveProperty('content')
        expect(member).not.toHaveProperty('ledgerEntries')
    })

    it('非法 deviceId 被拒绝', () => {
        expect(sanitizeMember({ name: 'x' })).toBeNull()
        expect(sanitizeMember({ deviceId: '' })).toBeNull()
    })

    it('share-card 白名单过滤且空判词拒绝', () => {
        const card = sanitizeCard({ deviceId: 'd1', verdictText: '今日安康', diary: '私密', notes: 'x' })
        expect(card).not.toBeNull()
        expect(card).not.toHaveProperty('diary')
        expect(card).not.toHaveProperty('notes')
        expect(sanitizeCard({ deviceId: 'd1', verdictText: '' })).toBeNull()
    })
})