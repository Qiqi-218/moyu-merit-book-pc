import { describe, it, expect } from 'vitest'
import { normalizeTraits, PERSONA_KEYS } from '../persona'
import type { PersonaTraits } from '@shared/types/models'

const MIN = 0.05
const MAX = 0.45

function expectValid(traits: PersonaTraits): void {
    let sum = 0
    for (const key of PERSONA_KEYS) {
        expect(traits[key]).toBeGreaterThanOrEqual(MIN - 1e-9)
        expect(traits[key]).toBeLessThanOrEqual(MAX + 1e-9)
        sum += traits[key]
    }
    expect(Math.abs(sum - 1)).toBeLessThan(0.001)
}

describe('normalizeTraits 边界与随机', () => {
    it('极端输入：一项 0.45、其余 0.05 不得超上限', () => {
        expectValid(normalizeTraits({ empathy: 0.45, calm: 0.05, tsundere: 0.05, cute: 0.05, cool: 0.05, humor: 0.05 }))
    })

    it('极端输入：一项极大、其余为 0', () => {
        expectValid(normalizeTraits({ empathy: 1000, calm: 0, tsundere: 0, cute: 0, cool: 0, humor: 0 }))
    })

    it('全部为 0 → 均分且合规', () => {
        expectValid(normalizeTraits({ empathy: 0, calm: 0, tsundere: 0, cute: 0, cool: 0, humor: 0 }))
    })

    it('非法/负数/无穷 → 合规', () => {
        expectValid(normalizeTraits({ empathy: Number.NaN, calm: -5, tsundere: Number.POSITIVE_INFINITY, cute: 0, cool: 0, humor: 0 }))
    })

    it('随机 1000 组均 ∈[0.05,0.45] 且 |sum-1|<0.001', () => {
        for (let i = 0; i < 1000; i += 1) {
            const input: Partial<PersonaTraits> = {}
            for (const key of PERSONA_KEYS) input[key] = Math.random() < 0.2 ? 0 : Math.random() * 10
            expectValid(normalizeTraits(input))
        }
    })

    it('随机偏置 1000 组（单项占优）均合规', () => {
        for (let i = 0; i < 1000; i += 1) {
            const input: Partial<PersonaTraits> = {}
            const pick = PERSONA_KEYS[i % PERSONA_KEYS.length]
            for (const key of PERSONA_KEYS) input[key] = key === pick ? Math.random() * 100 : 0
            expectValid(normalizeTraits(input))
        }
    })
})