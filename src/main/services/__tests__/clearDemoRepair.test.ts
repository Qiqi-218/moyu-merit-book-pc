import { randomUUID } from 'crypto'
import { mkdtemp } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import type { Activity, DataDocument, Event, Instance, LedgerEntry, TimerSession } from '@shared/types/models'
import { JsonStore } from '../../store/jsonStore'
import { BackupManager } from '../../store/backupManager'
import { createEmptyDocument } from '../../store/defaults'
import { repairDocument } from '../../store/repair'
import { ServiceContext } from '../context'
import { createProfile } from '../profileService'
import { generateToday } from '../instanceService'
import { checkIn } from '../activityService'
import { clearDemo } from '../backupOps'

const BASE_TIME = Date.UTC(2026, 4, 10, 2, 0, 0)
const NOW = new Date(BASE_TIME).toISOString()

async function makeContext(): Promise<ServiceContext> {
    const dir = await mkdtemp(join(tmpdir(), 'moyu-clear-demo-'))
    const store = new JsonStore(dir, '2.0.0', () => NOW)
    await store.load()
    return new ServiceContext(store, new BackupManager(dir), '2.0.0', 'build-time', () => undefined, () => BASE_TIME)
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

describe('清除示例数据与孤儿实例修复', () => {
    it('clearDemo 清理示例事项、今日非 demo 实例、打卡活动与流水', async () => {
        const ctx = await makeContext()
        const created = await createProfile(ctx, { nickname: '示例测试', bio: '', dayBoundaryHour: 4, loadDemo: true, avatarSeed: 1 })
        expect(created.ok).toBe(true)

        const generated = await generateToday(ctx)
        expect(generated.ok).toBe(true)

        const today = ctx.today()
        const todayInstances = ctx.doc.instances.filter((item) => item.businessDate === today && item.eventId.startsWith('demo_evt_'))
        expect(todayInstances.length).toBeGreaterThan(0)

        const target = todayInstances[0]
        expect(target).toBeTruthy()
        if (!target) return
        // 今日由示例事项生成的实例 id 非 demo 前缀
        expect(target.id.startsWith('demo_inst_')).toBe(false)
        const checked = await checkIn(ctx, { instanceId: target.id, requestId: randomUUID(), quantity: 1 })
        expect(checked.ok).toBe(true)
        expect(ctx.doc.activities.some((item) => item.instanceId === target.id)).toBe(true)

        const result = await clearDemo(ctx, true)
        expect(result.ok).toBe(true)
        if (!result.ok) return

        expect(ctx.doc.events.length).toBe(0)
        expect(ctx.doc.instances.length).toBe(0)
        expect(ctx.doc.activities.length).toBe(0)
        expect(ctx.doc.ledgerEntries.length).toBe(0)
        expect(ctx.doc.meta.demo.loaded).toBe(false)
        expect(ctx.doc.profile?.demoDataLoaded).toBe(false)
        expect(result.data.recalculatedDates.length).toBeGreaterThan(0)
        console.log('[CLEAR-DEMO] 清理后 events/instances/activities/ledger 均为空，recalculatedDates=', result.data.recalculatedDates.length)
    })

    it('demo.loaded=false 但存在孤儿实例时仍能清理', async () => {
        const ctx = await makeContext()
        const created = await createProfile(ctx, { nickname: '孤儿测试', bio: '', dayBoundaryHour: 4, loadDemo: true, avatarSeed: 1 })
        expect(created.ok).toBe(true)
        await generateToday(ctx)

        // 模拟旧版本只删了 demo 事项、但留下孤儿实例的状态
        await ctx.commit((draft) => {
            const demoEventIds = new Set(draft.meta.demo.eventIds)
            for (const event of draft.events) if (event.id.startsWith('demo_')) demoEventIds.add(event.id)
            draft.events = draft.events.filter((item) => !demoEventIds.has(item.id))
            draft.meta.demo.loaded = false
            if (draft.profile) draft.profile.demoDataLoaded = false
        })
        expect(ctx.doc.meta.demo.loaded).toBe(false)
        const orphanCount = ctx.doc.instances.length
        expect(orphanCount).toBeGreaterThan(0)
        expect(ctx.doc.instances.every((item) => !ctx.doc.events.some((event) => event.id === item.eventId))).toBe(true)

        const result = await clearDemo(ctx, true)
        expect(result.ok).toBe(true)
        if (!result.ok) return
        expect(ctx.doc.instances.length).toBe(0)
        expect(result.data.recalculatedDates.length).toBeGreaterThan(0)
        console.log('[CLEAR-DEMO] loaded=false 场景下清理孤儿实例', orphanCount, '→ 0')
    })

    it('repairDocument 删除孤儿实例及关联活动/流水，保留正常数据且幂等', () => {
        const doc: DataDocument = createEmptyDocument('2.0.0', NOW)
        doc.events.push(makeEvent('evt_ok'))
        doc.instances.push(makeInstance('inst_ok', 'evt_ok'), makeInstance('inst_orphan', 'evt_ghost'))
        doc.activities.push(makeActivity('act_ok', 'inst_ok'), makeActivity('act_orphan', 'inst_orphan'))
        doc.timerSessions.push(makeTimer('timer_orphan', 'inst_orphan'))
        doc.ledgerEntries.push(
            makeLedger('ledger_ok', '2026-05-10', 'act_ok', false),
            makeLedger('ledger_orphan', '2026-05-10', 'act_orphan', false),
            makeLedger('ledger_demo_ghost', '2026-05-10', 'ghost_unknown', true)
        )

        const result = repairDocument(doc)
        expect(result.changed).toBe(true)
        expect(result.doc.instances.map((item) => item.id)).toEqual(['inst_ok'])
        expect(result.doc.activities.map((item) => item.id)).toEqual(['act_ok'])
        expect(result.doc.timerSessions.length).toBe(0)
        expect(result.doc.ledgerEntries.map((item) => item.id)).toEqual(['ledger_ok'])
        expect(result.affectedDates).toContain('2026-05-10')

        const again = repairDocument(result.doc)
        expect(again.changed).toBe(false)
        expect(again.doc).toBe(result.doc)
        console.log('[REPAIR] 孤儿清理与幂等 PASS')
    })
})