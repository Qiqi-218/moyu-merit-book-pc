import { randomUUID } from 'crypto'
import { mkdtemp } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { addDays } from '@shared/dateUtils'
import type { Activity, DataDocument, Event, Instance, LedgerEntry, TimerSession } from '@shared/types/models'
import { JsonStore } from '../../store/jsonStore'
import { BackupManager } from '../../store/backupManager'
import { createEmptyDocument } from '../../store/defaults'
import { repairDocument } from '../../store/repair'
import { ServiceContext } from '../context'
import { createProfile } from '../profileService'
import { createEvent, removeEvent } from '../eventService'
import { checkIn } from '../activityService'
import { runSettlement } from '../settlementService'

const BASE_TIME = Date.UTC(2026, 4, 10, 2, 0, 0)
const NOW = new Date(BASE_TIME).toISOString()

async function makeContext(): Promise<ServiceContext> {
    const dir = await mkdtemp(join(tmpdir(), 'moyu-event-remove-'))
    const store = new JsonStore(dir, '2.0.0', () => NOW)
    await store.load()
    return new ServiceContext(store, new BackupManager(dir), '2.0.0', 'build-time', () => undefined, () => BASE_TIME)
}

async function makeProfile(ctx: ServiceContext): Promise<void> {
    const created = await createProfile(ctx, { nickname: '删除测试', bio: '', dayBoundaryHour: 4, loadDemo: false, avatarSeed: 1 })
    expect(created.ok).toBe(true)
}

function makeEvent(id: string): Event {
    return {
        id,
        kind: 'todo',
        title: '正常事项',
        notes: '',
        tagId: null,
        status: 'active',
        frequency: 'once',
        targetValue: 1,
        targetUnit: 'times',
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null
    }
}

function makeInstance(id: string, eventId: string, businessDate = '2026-05-10'): Instance {
    return {
        id,
        eventId,
        businessDate,
        windowStart: `${businessDate}T16:00:00.000Z`,
        windowEnd: `${businessDate}T15:59:59.000Z`,
        timezone: 'Asia/Shanghai',
        dayBoundaryHour: 4,
        status: 'pending',
        targetValue: 1,
        targetUnit: 'times',
        completedAt: null,
        createdAt: NOW
    }
}

function makeActivity(id: string, instanceId: string | null): Activity {
    return {
        id,
        instanceId,
        sourceKey: `test:${id}`,
        kind: 'checkin',
        purpose: null,
        occurredAt: NOW,
        recordedAt: NOW,
        quantity: 1,
        durationSeconds: 0,
        note: null,
        demo: false,
        revokedAt: null,
        createdAt: NOW
    }
}

function makeTimer(id: string, instanceId: string | null): TimerSession {
    return {
        id,
        instanceId,
        mode: 'countup',
        purpose: 'focus',
        plannedSeconds: null,
        status: 'finished',
        startedAt: NOW,
        resumedAt: null,
        finishedAt: NOW,
        accumulatedSeconds: 0,
        recordedActivityId: null,
        demo: false
    }
}

function makeLedger(id: string, businessDate: string, sourceId: string, demo: boolean): LedgerEntry {
    return {
        id,
        businessDate,
        sourceType: 'habitCheckin',
        sourceId,
        sourceVersion: 1,
        mindfulnessDelta: 1,
        freedomDelta: 0,
        ruleVersion: '1',
        reversedBy: null,
        demo,
        createdAt: NOW
    }
}

describe('删除事项级联清理与 repairDocument 孤儿活动', () => {
    it('删除事项移除今日未完成实例，已完成的同类历史实例保留', async () => {
        const ctx = await makeContext()
        await makeProfile(ctx)
        const created = await createEvent(ctx, { kind: 'todo', title: '待删事项', notes: '', tagId: 'health', frequency: 'once', targetValue: 1, targetUnit: 'times' })
        expect(created.ok).toBe(true)
        if (!created.ok) return
        const eventId = created.data.id
        const today = ctx.today()
        const todayInstance = ctx.doc.instances.find((item) => item.eventId === eventId && item.businessDate === today)
        expect(todayInstance).toBeTruthy()
        if (!todayInstance) return

        const historyId = `hist_done_${eventId}`
        await ctx.commit((draft) => {
            const base = draft.instances.find((item) => item.eventId === eventId && item.businessDate === today)
            if (!base) throw new Error('base missing')
            draft.instances.push({ ...base, id: historyId, businessDate: addDays(today, -1), status: 'completed', completedAt: NOW })
        })

        const result = await removeEvent(ctx, eventId, true)
        expect(result.ok).toBe(true)
        expect(ctx.doc.instances.some((item) => item.id === todayInstance.id)).toBe(false)
        expect(ctx.doc.instances.some((item) => item.id === historyId)).toBe(true)
        expect(ctx.doc.events.find((item) => item.id === eventId)?.deletedAt).not.toBeNull()
        console.log('[EVENT-REMOVE] 今日未完成实例已删，历史已完成实例保留')
    })

    it('删除前已有部分打卡与流水：活动/流水随实例清理，快照重算，其他事项不受影响', async () => {
        const ctx = await makeContext()
        await makeProfile(ctx)
        const evA = await createEvent(ctx, { kind: 'habit', title: '事项A', notes: '', tagId: 'health', frequency: 'daily', targetValue: 2, targetUnit: 'times' })
        const evB = await createEvent(ctx, { kind: 'habit', title: '事项B', notes: '', tagId: 'health', frequency: 'daily', targetValue: 1, targetUnit: 'times' })
        expect(evA.ok && evB.ok).toBe(true)
        if (!evA.ok || !evB.ok) return

        const today = ctx.today()
        const instA = ctx.doc.instances.find((item) => item.eventId === evA.data.id && item.businessDate === today)
        const instB = ctx.doc.instances.find((item) => item.eventId === evB.data.id && item.businessDate === today)
        expect(instA && instB).toBeTruthy()
        if (!instA || !instB) return

        const partial = await checkIn(ctx, { instanceId: instA.id, requestId: randomUUID(), quantity: 1 })
        expect(partial.ok).toBe(true)
        if (!partial.ok) return
        const actAId = partial.data.activity.id
        await checkIn(ctx, { instanceId: instB.id, requestId: randomUUID(), quantity: 1 })

        const settled = await runSettlement(ctx, today)
        expect(settled.ok).toBe(true)
        if (!settled.ok) return
        const beforeDelta = settled.data.snapshot.mindfulnessDelta

        const removed = await removeEvent(ctx, evA.data.id, true)
        expect(removed.ok).toBe(true)

        expect(ctx.doc.activities.some((item) => item.id === actAId)).toBe(false)
        expect(ctx.doc.ledgerEntries.some((item) => item.sourceId === actAId || item.sourceId === instA.id)).toBe(false)
        // 其他事项不受影响
        expect(ctx.doc.instances.some((item) => item.id === instB.id)).toBe(true)
        expect(ctx.doc.activities.some((item) => item.instanceId === instB.id)).toBe(true)
        // 快照按剩余流水重算
        const snapshot = ctx.doc.snapshots.find((item) => item.businessDate === today)
        expect(snapshot).toBeTruthy()
        expect((snapshot?.mindfulnessDelta ?? 0)).toBeLessThan(beforeDelta)
        console.log('[EVENT-REMOVE] 活动/流水已清理，快照重算 from', beforeDelta, 'to', snapshot?.mindfulnessDelta)
    })

    it('repairDocument 清理悬空活动与流水（instanceId 指向不存在实例）且幂等', () => {
        const doc: DataDocument = createEmptyDocument('2.0.0', NOW)
        doc.events.push(makeEvent('evt_ok'))
        doc.instances.push(makeInstance('inst_ok', 'evt_ok'))
        doc.activities.push(
            makeActivity('act_ok', 'inst_ok'),
            makeActivity('act_dangling', 'inst_missing'),
            makeActivity('act_free', null)
        )
        doc.timerSessions.push(makeTimer('timer_dangling', 'inst_missing'))
        doc.ledgerEntries.push(
            makeLedger('ledger_ok', '2026-05-10', 'act_ok', false),
            makeLedger('ledger_dangling', '2026-05-10', 'act_dangling', false),
            makeLedger('ledger_free', '2026-05-10', 'act_free', false)
        )

        const result = repairDocument(doc)
        expect(result.changed).toBe(true)
        expect(result.doc.activities.map((item) => item.id).sort()).toEqual(['act_free', 'act_ok'])
        expect(result.doc.timerSessions.length).toBe(0)
        expect(result.doc.ledgerEntries.map((item) => item.id).sort()).toEqual(['ledger_free', 'ledger_ok'])
        expect(result.affectedDates).toContain('2026-05-10')

        const again = repairDocument(result.doc)
        expect(again.changed).toBe(false)
        console.log('[REPAIR] 悬空活动/计时/流水清理与幂等 PASS')
    })

    it('正常数据（事件/实例/活动/流水齐全）执行 repairDocument 后完全不变', () => {
        const doc: DataDocument = createEmptyDocument('2.0.0', NOW)
        doc.events.push(makeEvent('evt_ok'))
        doc.instances.push(makeInstance('inst_ok', 'evt_ok'))
        doc.activities.push(makeActivity('act_ok', 'inst_ok'), makeActivity('act_free', null))
        doc.ledgerEntries.push(
            makeLedger('ledger_ok', '2026-05-10', 'act_ok', false),
            makeLedger('ledger_free', '2026-05-10', 'act_free', false)
        )

        const result = repairDocument(doc)
        expect(result.changed).toBe(false)
        expect(result.doc).toBe(doc)
        expect(result.affectedDates.length).toBe(0)
        expect(doc.instances.length).toBe(1)
        expect(doc.activities.length).toBe(2)
        expect(doc.ledgerEntries.length).toBe(2)
        console.log('[REPAIR] 正常数据保持不变 PASS')
    })
})