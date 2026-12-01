import type { BusinessDate, DataDocument } from '@shared/types/models'
import { compareDate } from '@shared/dateUtils'
import { recalculateFrom } from '../domain/settlement'

export interface RepairResult {
    doc: DataDocument
    changed: boolean
    affectedDates: BusinessDate[]
}

// 修复孤儿实例及其关联记录：仅作用于「事件已被删除」的实例与「实例已不存在」的活动/计时，避免误删正常流水
export function repairDocument(doc: DataDocument): RepairResult {
    const eventIds = new Set(doc.events.map((item) => item.id))

    const orphanInstances = doc.instances.filter((item) => !eventIds.has(item.eventId))
    const orphanInstanceIds = new Set(orphanInstances.map((item) => item.id))

    const instanceIds = new Set(doc.instances.map((item) => item.id))
    // 孤儿活动：关联实例本次被删，或关联实例已不存在（历史遗留的悬空引用）；instanceId 为 null 的独立记录不处理
    const orphanActivities = doc.activities.filter(
        (item) => item.instanceId !== null && (orphanInstanceIds.has(item.instanceId) || !instanceIds.has(item.instanceId))
    )
    const orphanActivityIds = new Set(orphanActivities.map((item) => item.id))

    // 孤儿计时：同上，instanceId 为 null 的不处理
    const orphanTimers = doc.timerSessions.filter(
        (item) => item.instanceId !== null && (orphanInstanceIds.has(item.instanceId) || !instanceIds.has(item.instanceId))
    )
    const orphanTimerIds = new Set(orphanTimers.map((item) => item.id))

    // 删除孤儿实例与其活动后仍然有效的来源（实例 / 活动 / 手记），用于判断 demo 流水是否还有有效来源
    const remainingInstanceIds = new Set(doc.instances.filter((item) => !orphanInstanceIds.has(item.id)).map((item) => item.id))
    const remainingActivityIds = new Set(doc.activities.filter((item) => !orphanActivityIds.has(item.id)).map((item) => item.id))
    const remainingDiaryIds = new Set(doc.diaries.map((item) => item.id))
    const validSourceIds = new Set<string>([...remainingInstanceIds, ...remainingActivityIds, ...remainingDiaryIds])

    const orphanLedger = doc.ledgerEntries.filter((entry) => {
        if (orphanInstanceIds.has(entry.sourceId) || orphanActivityIds.has(entry.sourceId)) return true
        // demo 流水若已无对应来源，一并清理；正常流水（demo=false）不受此条影响
        if (entry.demo === true && !validSourceIds.has(entry.sourceId)) return true
        return false
    })
    const orphanLedgerIds = new Set(orphanLedger.map((entry) => entry.id))

    if (orphanInstances.length === 0 && orphanActivities.length === 0 && orphanTimers.length === 0 && orphanLedger.length === 0) {
        return { doc, changed: false, affectedDates: [] }
    }

    const dateSet = new Set<BusinessDate>()
    for (const item of orphanInstances) dateSet.add(item.businessDate)
    for (const entry of orphanLedger) dateSet.add(entry.businessDate)
    const affectedDates = [...dateSet].sort(compareDate)

    const nextLedger = doc.ledgerEntries.filter((entry) => !orphanLedgerIds.has(entry.id))
    let snapshots = doc.snapshots
    if (affectedDates.length > 0) {
        const earliest = affectedDates[0]
        if (earliest) snapshots = recalculateFrom(doc.snapshots, nextLedger, earliest).snapshots
    }

    const next: DataDocument = {
        ...doc,
        instances: doc.instances.filter((item) => !orphanInstanceIds.has(item.id)),
        activities: doc.activities.filter((item) => !orphanActivityIds.has(item.id)),
        timerSessions: doc.timerSessions.filter((item) => !orphanTimerIds.has(item.id)),
        ledgerEntries: nextLedger,
        snapshots
    }

    return { doc: next, changed: true, affectedDates }
}