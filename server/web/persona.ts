// AI 性格系统：6 维性格倾向的汇总计算、每日演化与归一化
// 只读取汇总信号（计数、完成率、分钟、标签名称、时段分布、连续天数），不读取任何事项标题或正文

import { PERSONA_KEYS, PERSONA_LABELS } from '@shared/constants'
import type { AiPersonaMeta, BusinessDate, DataDocument, PersonaKey, PersonaTraits } from '@shared/types/models'
import { toPlainLocal } from '../../src/main/domain/businessDay'

export { PERSONA_KEYS, PERSONA_LABELS }

export interface PersonaSignals {
    emotionRecords7d: number
    focusMinutes7d: number
    lateNightRatio: number
    restTagsRatio: number
    completionRate: number
    streakDays: number
    emotionTags: Array<{ name: string; count: number }>
}

export function isPersonaKey(value: unknown): value is PersonaKey {
    return typeof value === 'string' && (PERSONA_KEYS as readonly string[]).includes(value)
}

export function defaultTraits(): PersonaTraits {
    const base = 1 / PERSONA_KEYS.length
    const traits = {} as PersonaTraits
    for (const key of PERSONA_KEYS) traits[key] = base
    return traits
}

export function defaultAiMeta(): AiPersonaMeta {
    return { persona: 'empathy', traits: defaultTraits(), daily: null }
}

const TRAIT_MIN = 0.05
const TRAIT_MAX = 0.45
const TRAIT_EPS = 1e-10

function round4(value: number): number {
    return Math.round(value * 10000) / 10000
}

// 归一化：先按原始权重归一化，再迭代“裁剪到 [0.05,0.45] + 重新归一化”直至收敛，
// 保证每项都在 [0.05,0.45] 且总和≈1；最后四舍五入到 4 位，并把与 1 的微小余量
// 只分配给仍有空间的项（优先当前最大项，且不越过上下限）。
export function normalizeTraits(input: Partial<PersonaTraits>): PersonaTraits {
    const values = {} as PersonaTraits
    let positive = 0
    for (const key of PERSONA_KEYS) {
        const raw = Number(input[key])
        const weight = Number.isFinite(raw) && raw > 0 ? raw : 0
        values[key] = weight
        positive += weight
    }
    // 全部为 0 / 非法 → 均分
    if (positive <= 0) return defaultTraits()

    for (let iter = 0; iter < 500; iter += 1) {
        let sum = 0
        for (const key of PERSONA_KEYS) sum += values[key]
        if (sum <= 0) return defaultTraits()
        let maxDelta = 0
        const next = {} as PersonaTraits
        for (const key of PERSONA_KEYS) {
            const normalized = values[key] / sum
            const clamped = Math.min(TRAIT_MAX, Math.max(TRAIT_MIN, normalized))
            next[key] = clamped
            maxDelta = Math.max(maxDelta, Math.abs(clamped - values[key]))
        }
        for (const key of PERSONA_KEYS) values[key] = next[key]
        if (maxDelta < TRAIT_EPS) break
    }

    const rounded = {} as PersonaTraits
    let sum = 0
    for (const key of PERSONA_KEYS) {
        const value = Math.min(TRAIT_MAX, Math.max(TRAIT_MIN, round4(values[key])))
        rounded[key] = value
        sum += value
    }
    let diff = round4(1 - round4(sum))
    let guard = 0
    while (Math.abs(diff) > 1e-9 && guard < 100) {
        guard += 1
        let target: PersonaKey | null = null
        if (diff > 0) {
            for (const key of PERSONA_KEYS) {
                if (rounded[key] < TRAIT_MAX - 1e-9 && (target === null || rounded[key] > rounded[target])) target = key
            }
            if (target === null) break
            const step = Math.min(diff, TRAIT_MAX - rounded[target], 0.0001)
            rounded[target] = round4(rounded[target] + step)
            diff = round4(diff - step)
        } else {
            for (const key of PERSONA_KEYS) {
                if (rounded[key] > TRAIT_MIN + 1e-9 && (target === null || rounded[key] > rounded[target])) target = key
            }
            if (target === null) break
            const step = Math.min(-diff, rounded[target] - TRAIT_MIN, 0.0001)
            rounded[target] = round4(rounded[target] - step)
            diff = round4(diff + step)
        }
    }
    return rounded
}

// 设置口吻：该维度 +0.3 后归一化
export function bumpTraits(traits: PersonaTraits, persona: PersonaKey): PersonaTraits {
    const next = { ...traits }
    next[persona] = (next[persona] ?? 0) + 0.3
    return normalizeTraits(next)
}

// 每日演化：先衰减 ×0.98，再按规则累加，最后归一化
export function applyDailyTraits(traits: PersonaTraits, signals: PersonaSignals): PersonaTraits {
    const next = {} as PersonaTraits
    for (const key of PERSONA_KEYS) next[key] = (traits[key] ?? 0) * 0.98
    if (signals.emotionRecords7d >= 3) {
        next.empathy += 0.1
        next.calm += 0.05
    }
    if (signals.focusMinutes7d >= 60) {
        next.cool += 0.08
        next.calm += 0.05
    }
    if (signals.lateNightRatio >= 0.3) {
        next.tsundere += 0.05
    }
    if (signals.restTagsRatio >= 0.2 || signals.completionRate < 0.5) {
        next.humor += 0.08
        next.cute += 0.05
    }
    if (signals.streakDays >= 3) {
        next.calm += 0.05
    }
    return normalizeTraits(next)
}

function shiftDate(date: string, delta: number): string {
    const base = new Date(`${date}T00:00:00Z`)
    base.setUTCDate(base.getUTCDate() + delta)
    return base.toISOString().slice(0, 10)
}

function recentDates(today: BusinessDate, count: number): Set<string> {
    const set = new Set<string>()
    for (let i = 0; i < count; i += 1) set.add(shiftDate(today, -i))
    return set
}

function localDateOf(instant: string, timeZone: string): string {
    const plain = toPlainLocal(instant, timeZone)
    return new Date(plain).toISOString().slice(0, 10)
}

function localHourOf(instant: string, timeZone: string): number {
    const plain = toPlainLocal(instant, timeZone)
    return new Date(plain).getUTCHours()
}

function isRestTag(id: string, name: string): boolean {
    if (id === 'rest' || id === 'entertainment') return true
    return /休息|摸鱼|娱乐|游戏|放松|影音/.test(name)
}

export function buildSignals(doc: DataDocument, today: BusinessDate): PersonaSignals {
    const timeZone = doc.settings.timezone || 'Asia/Shanghai'
    const last7 = recentDates(today, 7)

    const emotionTagIds = new Set(doc.tags.filter((tag) => tag.kind === 'emotion').map((tag) => tag.id))
    const tagNameById = new Map(doc.tags.map((tag) => [tag.id, tag.name] as const))
    const restTagIds = new Set(
        doc.tags.filter((tag) => tag.kind === 'activity' && isRestTag(tag.id, tag.name)).map((tag) => tag.id)
    )

    const diaries = doc.diaries.filter((diary) => !diary.deletedAt && last7.has(diary.businessDate))
    let emotionRecords7d = 0
    let restRecords = 0
    const emotionFrequency = new Map<string, number>()
    for (const diary of diaries) {
        let hasRest = false
        for (const tagId of diary.tagIds) {
            if (emotionTagIds.has(tagId)) {
                emotionRecords7d += 1
                const name = tagNameById.get(tagId) ?? tagId
                emotionFrequency.set(name, (emotionFrequency.get(name) ?? 0) + 1)
            }
            if (restTagIds.has(tagId)) hasRest = true
        }
        if (hasRest) restRecords += 1
    }

    const activities = doc.activities.filter(
        (activity) => !activity.revokedAt && last7.has(localDateOf(activity.occurredAt, timeZone))
    )
    let focusSeconds = 0
    let lateCount = 0
    for (const activity of activities) {
        if (activity.purpose === 'focus') focusSeconds += activity.durationSeconds
        const hour = localHourOf(activity.occurredAt, timeZone)
        if (hour >= 22 || hour < 2) lateCount += 1
    }

    const instances = doc.instances.filter((instance) => last7.has(instance.businessDate))
    const completed = instances.filter((instance) => instance.status === 'completed').length
    const completionRate = instances.length > 0 ? completed / instances.length : 1

    const activeDates = new Set(activities.map((activity) => localDateOf(activity.occurredAt, timeZone)))
    let streakDays = 0
    let cursor = today
    while (activeDates.has(cursor)) {
        streakDays += 1
        cursor = shiftDate(cursor, -1)
    }

    const emotionTags = [...emotionFrequency.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)

    return {
        emotionRecords7d,
        focusMinutes7d: Math.round(focusSeconds / 60),
        lateNightRatio: activities.length > 0 ? lateCount / activities.length : 0,
        restTagsRatio: diaries.length > 0 ? restRecords / diaries.length : 0,
        completionRate,
        streakDays,
        emotionTags
    }
}

export function personaLabel(persona: PersonaKey): string {
    return PERSONA_LABELS[persona] ?? '温柔'
}

function topTraits(traits: PersonaTraits, count: number): string {
    return [...PERSONA_KEYS]
        .sort((a, b) => traits[b] - traits[a])
        .slice(0, count)
        .map((key) => `${PERSONA_LABELS[key]}${Math.round(traits[key] * 100)}%`)
        .join('、')
}

// 供各类提示词复用的语气与性格摘要
export function toneBrief(persona: PersonaKey, traits: PersonaTraits): string {
    return `请以「${personaLabel(persona)}」的口吻回应，性格倾向为：${topTraits(traits, 3)}。`
}

// 隐私安全的信号摘要（仅汇总，不含标题/正文）
export function signalSummary(signals: PersonaSignals): string {
    const parts = [
        `情绪记录 ${signals.emotionRecords7d} 条`,
        `专注 ${signals.focusMinutes7d} 分钟`,
        `完成率 ${Math.round(signals.completionRate * 100)}%`,
        `连续 ${signals.streakDays} 天`
    ]
    if (signals.emotionTags.length > 0) {
        parts.push(`情绪标签：${signals.emotionTags.map((item) => `${item.name}×${item.count}`).join('、')}`)
    }
    return parts.join('；')
}

// 失败回退时使用的规则寄语
export function ruleDaily(persona: PersonaKey, signals: PersonaSignals): string {
    const label = personaLabel(persona)
    if (signals.streakDays >= 3) return `「${label}」已连续修行 ${signals.streakDays} 天，愿你继续从容，静水流深。`
    if (signals.emotionRecords7d >= 3) return `「${label}」这些天你认真记下心情，愿你被温柔以待，也温柔待己。`
    return `「${label}」今日宜安住当下，泡一杯茶，做一件小事，便已很好。`
}