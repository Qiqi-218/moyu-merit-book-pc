import { fail, ok } from '@shared/result'
import type { Result } from '@shared/result'
import type { ClearDemoResult } from '@shared/types/dto'
import type { BusinessDate } from '@shared/types/models'
import { compareDate } from '@shared/dateUtils'
import { validateConfirmClear } from '@shared/validators'
import { emptyDemoMeta, createEmptyDocument } from '../store/defaults'
import { recalculateFrom } from '../domain/settlement'
import { repairDocument } from '../store/repair'
import { logger } from '../utils/logger'
import type { ServiceContext } from './context'


export async function clearDemo(ctx: ServiceContext, confirm: boolean): Promise<Result<ClearDemoResult>> {
    if (confirm !== true) return fail('E_FORBIDDEN', '请先确认清除示例数据')
    try {
        const outcome = await ctx.commit((draft) => {
            const demo = draft.meta.demo
            // 事件归属：demo 记录的 id ∪ 以 demo_ 前缀或 demo 标记的事项
            const demoEventIds = new Set<string>(demo.eventIds)
            for (const event of draft.events) {
                if (event.id.startsWith('demo_') || (event as { demo?: boolean }).demo === true) demoEventIds.add(event.id)
            }
            const removedEvents = draft.events.filter((item) => demoEventIds.has(item.id))
            // 实例：事件归属（含今日由示例事项生成的非 demo id 实例）或 demo 记录
            const removedInstances = draft.instances.filter((item) => demoEventIds.has(item.eventId) || demo.instanceIds.includes(item.id))
            const removedInstanceIds = new Set(removedInstances.map((item) => item.id))
            // 活动：demo 记录、关联被删实例、或 demo 标记
            const removedActivities = draft.activities.filter((item) => demo.activityIds.includes(item.id) || (item.instanceId !== null && removedInstanceIds.has(item.instanceId)) || item.demo)
            const removedActivityIds = new Set(removedActivities.map((item) => item.id))
            // 流水：demo 记录、来源为被删实例/活动、或 demo 标记
            const removedLedger = draft.ledgerEntries.filter((item) => demo.ledgerIds.includes(item.id) || removedInstanceIds.has(item.sourceId) || removedActivityIds.has(item.sourceId) || item.demo)
            const removedLedgerIds = new Set(removedLedger.map((item) => item.id))
            // 计时：demo 记录、关联被删实例、或 demo 标记
            const removedTimers = draft.timerSessions.filter((item) => demo.timerIds.includes(item.id) || (item.instanceId !== null && removedInstanceIds.has(item.instanceId)) || item.demo)
            const removedTimerIds = new Set(removedTimers.map((item) => item.id))
            // 手记：demo 记录或 demo 标记
            const removedDiaries = draft.diaries.filter((item) => demo.diaryIds.includes(item.id) || item.demo)
            const removedDiaryIds = new Set(removedDiaries.map((item) => item.id))

            // 受影响日期：示例快照日期 ∪ 被删实例/流水的业务日期
            const dates = new Set<BusinessDate>(demo.snapshotDates)
            for (const item of removedInstances) dates.add(item.businessDate)
            for (const entry of removedLedger) dates.add(entry.businessDate)

            draft.events = draft.events.filter((item) => !demoEventIds.has(item.id))
            draft.instances = draft.instances.filter((item) => !removedInstanceIds.has(item.id))
            draft.activities = draft.activities.filter((item) => !removedActivityIds.has(item.id))
            draft.ledgerEntries = draft.ledgerEntries.filter((item) => !removedLedgerIds.has(item.id))
            draft.timerSessions = draft.timerSessions.filter((item) => !removedTimerIds.has(item.id))
            draft.diaries = draft.diaries.filter((item) => !removedDiaryIds.has(item.id))

            if (dates.size > 0) {
                draft.snapshots = draft.snapshots.filter((item) => !dates.has(item.businessDate))
                draft.verdicts = draft.verdicts.filter((item) => !dates.has(item.businessDate))
                const earliest = [...dates].sort(compareDate)[0]
                if (earliest) draft.snapshots = recalculateFrom(draft.snapshots, draft.ledgerEntries, earliest).snapshots
            }

            draft.meta.demo = emptyDemoMeta()
            if (draft.profile) draft.profile.demoDataLoaded = false

            // 兜底：清理事件已不存在的孤儿实例及其关联（兼容旧版本遗留与 demo.loaded=false 的情况）
            const repaired = repairDocument(draft)
            if (repaired.changed) {
                draft.instances = repaired.doc.instances
                draft.activities = repaired.doc.activities
                draft.timerSessions = repaired.doc.timerSessions
                draft.ledgerEntries = repaired.doc.ledgerEntries
                draft.snapshots = repaired.doc.snapshots
                for (const date of repaired.affectedDates) dates.add(date)
            }

            const removed = removedEvents.length + removedInstances.length + removedActivities.length + removedLedger.length
            ctx.logChange('backup', 'clear-demo', 'clear', null, `清除示例 ${removedEvents.length} 个事项`)
            return { removed, dates: [...dates].sort(compareDate) }
        })
        ctx.broadcast('settlement')
        ctx.broadcast('events')
        ctx.broadcast('diary')
        return ok({ removed: outcome.removed, recalculatedDates: outcome.dates })
    } catch (error) {
        logger.error('backup', `清除示例失败：${error instanceof Error ? error.message : String(error)}`)
        return fail('E_IO')
    }
}

export async function clearAll(ctx: ServiceContext, confirmText: string): Promise<Result<void>> {
    const check = validateConfirmClear(confirmText)
    if (!check.valid) return fail('E_FORBIDDEN', check.message)
    try {
        const next = createEmptyDocument(ctx.appVersion, ctx.nowIso())
        await ctx.backup.snapshot(ctx.doc, 'preimport')
        await ctx.store.replace(next)
        ctx.unlocked = true
        ctx.broadcast('profile')
        ctx.broadcast('settlement')
        return ok(undefined)
    } catch (error) {
        logger.error('backup', `清除数据失败：${error instanceof Error ? error.message : String(error)}`)
        return fail('E_IO')
    }
}