import { randomUUID } from 'crypto'
import { mkdtemp } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { addDays } from '@shared/dateUtils'
import { JsonStore } from '../../store/jsonStore'
import { BackupManager } from '../../store/backupManager'
import { ServiceContext } from '../context'
import { createProfile } from '../profileService'
import { createEvent, changeEventStatus } from '../eventService'
import { checkIn } from '../activityService'
import { generateToday, listByDate } from '../instanceService'

const BASE_TIME = Date.UTC(2026, 4, 10, 2, 0, 0)
const NOW = new Date(BASE_TIME).toISOString()

async function makeContext(): Promise<ServiceContext> {
    const dir = await mkdtemp(join(tmpdir(), 'moyu-event-status-'))
    const store = new JsonStore(dir, '2.0.0', () => NOW)
    await store.load()
    return new ServiceContext(store, new BackupManager(dir), '2.0.0', 'build-time', () => undefined, () => BASE_TIME)
}

async function makeProfile(ctx: ServiceContext): Promise<void> {
    const created = await createProfile(ctx, { nickname: '状态测试', bio: '', dayBoundaryHour: 4, loadDemo: false, avatarSeed: 1 })
    expect(created.ok).toBe(true)
}

async function addCompletedHistory(ctx: ServiceContext, eventId: string): Promise<string> {
    const today = ctx.today()
    const historyId = `hist_${eventId}`
    await ctx.commit((draft) => {
        const base = draft.instances.find((item) => item.eventId === eventId && item.businessDate === today)
        if (!base) throw new Error('base missing')
        draft.instances.push({ ...base, id: historyId, businessDate: addDays(today, -1), status: 'completed', completedAt: NOW })
    })
    return historyId
}

describe('事项状态切换级联与打卡/查询校验', () => {
    it('暂停：今日未完成实例消失、已完成保留；checkIn 返回 E_VALIDATION', async () => {
        const ctx = await makeContext()
        await makeProfile(ctx)
        const created = await createEvent(ctx, { kind: 'habit', title: '暂停事项', notes: '', tagId: 'health', frequency: 'daily', targetValue: 2, targetUnit: 'times' })
        expect(created.ok).toBe(true)
        if (!created.ok) return
        const eventId = created.data.id
        const today = ctx.today()
        const todayInstance = ctx.doc.instances.find((item) => item.eventId === eventId && item.businessDate === today)
        expect(todayInstance).toBeTruthy()
        if (!todayInstance) return
        const historyId = await addCompletedHistory(ctx, eventId)

        const paused = await changeEventStatus(ctx, eventId, 'paused')
        expect(paused.ok).toBe(true)
        expect(ctx.doc.instances.some((item) => item.id === todayInstance.id)).toBe(false)
        expect(ctx.doc.instances.some((item) => item.id === historyId)).toBe(true)

        const blocked = await checkIn(ctx, { instanceId: historyId, requestId: randomUUID(), quantity: 1 })
        expect(blocked.ok).toBe(false)
        if (!blocked.ok) expect(blocked.error.code).toBe('E_VALIDATION')
        console.log('[STATUS] paused 级联与打卡拦截 PASS')
    })

    it('结束：今日未完成实例消失；恢复 active 后 generateToday 重新生成今日课业', async () => {
        const ctx = await makeContext()
        await makeProfile(ctx)
        const created = await createEvent(ctx, { kind: 'habit', title: '结束事项', notes: '', tagId: 'health', frequency: 'daily', targetValue: 1, targetUnit: 'times' })
        expect(created.ok).toBe(true)
        if (!created.ok) return
        const eventId = created.data.id
        const today = ctx.today()
        const todayInstance = ctx.doc.instances.find((item) => item.eventId === eventId && item.businessDate === today)
        expect(todayInstance).toBeTruthy()
        if (!todayInstance) return
        const historyId = await addCompletedHistory(ctx, eventId)

        const ended = await changeEventStatus(ctx, eventId, 'ended')
        expect(ended.ok).toBe(true)
        expect(ctx.doc.instances.some((item) => item.id === todayInstance.id)).toBe(false)
        expect(ctx.doc.instances.some((item) => item.id === historyId)).toBe(true)

        const back = await changeEventStatus(ctx, eventId, 'active')
        expect(back.ok).toBe(true)
        const generated = await generateToday(ctx)
        expect(generated.ok).toBe(true)
        const regenerated = ctx.doc.instances.some(
            (item) => item.eventId === eventId && item.businessDate === today && item.completedAt === null
        )
        expect(regenerated).toBe(true)
        console.log('[STATUS] ended 级联与 active 重新生成 PASS')
    })

    it('按日查询不返回暂停/结束/已删除事件的实例', async () => {
        const ctx = await makeContext()
        await makeProfile(ctx)
        const active = await createEvent(ctx, { kind: 'habit', title: '活跃事项', notes: '', tagId: 'health', frequency: 'daily', targetValue: 1, targetUnit: 'times' })
        const pausedEv = await createEvent(ctx, { kind: 'habit', title: '暂停脏数据', notes: '', tagId: 'health', frequency: 'daily', targetValue: 1, targetUnit: 'times' })
        const endedEv = await createEvent(ctx, { kind: 'habit', title: '结束脏数据', notes: '', tagId: 'health', frequency: 'daily', targetValue: 1, targetUnit: 'times' })
        const deletedEv = await createEvent(ctx, { kind: 'habit', title: '删除脏数据', notes: '', tagId: 'health', frequency: 'daily', targetValue: 1, targetUnit: 'times' })
        expect(active.ok && pausedEv.ok && endedEv.ok && deletedEv.ok).toBe(true)
        if (!active.ok || !pausedEv.ok || !endedEv.ok || !deletedEv.ok) return

        // 直接改状态但不清理实例，模拟历史脏数据（绕过 changeEventStatus 的级联）
        await ctx.commit((draft) => {
            const paused = draft.events.find((item) => item.id === pausedEv.data.id)
            if (paused) paused.status = 'paused'
            const ended = draft.events.find((item) => item.id === endedEv.data.id)
            if (ended) ended.status = 'ended'
            const removed = draft.events.find((item) => item.id === deletedEv.data.id)
            if (removed) {
                removed.status = 'ended'
                removed.deletedAt = NOW
            }
        })

        const list = listByDate(ctx, ctx.today())
        expect(list.ok).toBe(true)
        if (!list.ok) return
        expect(list.data.length).toBe(1)
        expect(list.data[0]?.eventId).toBe(active.data.id)
        console.log('[STATUS] 按日查询过滤暂停/结束/删除实例 PASS')
    })
})