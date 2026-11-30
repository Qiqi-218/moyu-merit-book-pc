import { fail, ok } from '@shared/result'
import type { Result } from '@shared/result'
import type { ClearDemoResult } from '@shared/types/dto'
import type { BusinessDate } from '@shared/types/models'
import { compareDate } from '@shared/dateUtils'
import { validateConfirmClear } from '@shared/validators'
import { emptyDemoMeta, createEmptyDocument } from '../store/defaults'
import { recalculateFrom } from '../domain/settlement'
import { logger } from '../utils/logger'
import type { ServiceContext } from './context'


export async function clearDemo(ctx: ServiceContext, confirm: boolean): Promise<Result<ClearDemoResult>> {
    if (confirm !== true) return fail('E_FORBIDDEN', '请先确认清除示例数据')
    const demo = ctx.doc.meta.demo
    if (!demo.loaded) return ok({ removed: 0, recalculatedDates: [] })
    try {
        const removed = await ctx.commit((draft) => {
            const dates = new Set<BusinessDate>(demo.snapshotDates)
            for (const entry of draft.ledgerEntries.filter((item) => item.demo || demo.ledgerIds.includes(item.id))) dates.add(entry.businessDate)
            const earliest = [...dates].sort(compareDate)[0] ?? ctx.today()
            draft.events = draft.events.filter((item) => !demo.eventIds.includes(item.id))
            draft.instances = draft.instances.filter((item) => !demo.instanceIds.includes(item.id))
            draft.activities = draft.activities.filter((item) => !demo.activityIds.includes(item.id) && !item.demo)
            draft.diaries = draft.diaries.filter((item) => !demo.diaryIds.includes(item.id) && !item.demo)
            draft.ledgerEntries = draft.ledgerEntries.filter((item) => !demo.ledgerIds.includes(item.id) && !item.demo)
            draft.timerSessions = draft.timerSessions.filter((item) => !demo.timerIds.includes(item.id) && !item.demo)
            draft.snapshots = draft.snapshots.filter((item) => !dates.has(item.businessDate))
            draft.verdicts = draft.verdicts.filter((item) => !dates.has(item.businessDate))
            const recalculated = recalculateFrom(draft.snapshots, draft.ledgerEntries, earliest)
            draft.snapshots = recalculated.snapshots
            draft.meta.demo = emptyDemoMeta()
            if (draft.profile) draft.profile.demoDataLoaded = false
            ctx.logChange('backup', 'clear-demo', 'clear', null, `清除示例 ${demo.eventIds.length} 个事项`)
            return { removed: demo.eventIds.length + demo.activityIds.length + demo.diaryIds.length, dates: recalculated.affectedDates }
        })
        ctx.broadcast('settlement')
        ctx.broadcast('events')
        ctx.broadcast('diary')
        return ok({ removed: removed.removed, recalculatedDates: removed.dates })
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