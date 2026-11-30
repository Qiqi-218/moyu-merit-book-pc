import { IPC } from '@shared/ipc'
import type { InvokeChannel } from '@shared/ipc'
import { ok } from '@shared/result'
import type { Result } from '@shared/result'
import type {
    ArchivePeriodQuery,
    ArchiveQuery,
    BatchArchiveInput,
    BatchRescheduleInput,
    CheckInInput,
    ClearAllInput,
    CopyLastWeekInput,
    CreateProfileInput,
    CreateTagInput,
    DiaryInput,
    DraftScope,
    EventInput,
    EventListQuery,
    HistoryQuery,
    RevokeInput,
    SetInstanceStatusInput,
    SetPassphraseInput,
    SettingsPatch,
    TimerOpenMiniResult,
    TimerRecordInput,
    TimerStartInput,
    TrendQuery,
    UpdateProfileInput,
    UpdateTagInput,
    WindowState
} from '@shared/types/dto'
import type { Settings } from '@shared/types/models'
import type {
    OnlineConnectInput,
    OnlineRegisterInput,
    OnlineRoomCreateInput,
    OnlineRoomJoinInput,
    OnlineShareInput,
    OnlineStateInput,
    OnlineFriendAddInput,
    OnlineFriendRemoveInput,
    OnlineFriendInviteInput,
    OnlineFriendActionInput,
    OnlineChatInput,
    OnlineAnnounceInput,
    OnlineKickInput,
    OnlineTransferHostInput,
    OnlineFocusStartInput,
    OnlineTeamGoalInput,
    OnlineCheerInput,
    OnlineVerdictLikeInput,
    OnlineVerdictConsensusInput
} from '@shared/types/online'
import type { ServiceContext } from '../services/context'
import * as profileSvc from '../services/profileService'
import * as settingsSvc from '../services/settingsService'
import * as rulesSvc from '../services/rulesService'
import * as tagSvc from '../services/tagService'
import * as eventSvc from '../services/eventService'
import * as instanceSvc from '../services/instanceService'
import * as activitySvc from '../services/activityService'
import * as timerSvc from '../services/timerService'
import * as diarySvc from '../services/diaryService'
import * as settlementSvc from '../services/settlementService'
import * as achievementSvc from '../services/achievementService'
import * as recordsSvc from '../services/recordsService'
import * as insightsSvc from '../services/insightsService'
import * as onlineSvc from '../online/onlineService'
import { clearAll, clearDemo } from '../services/backupOps'

export interface ChannelPlatformOps {
    appBootstrap(ctx: ServiceContext): Promise<Result<unknown>>
    appVersion(ctx: ServiceContext): Promise<Result<unknown>>
    openDataDir(ctx: ServiceContext): Promise<Result<unknown>>
    openRulesFile(ctx: ServiceContext): Promise<Result<unknown>>
    quitApp(): void
    windowState(): WindowState
    minimize(): void
    toggleMaximize(): WindowState
    close(): void
    setFullscreen(value: boolean): WindowState
    setMiniAlwaysOnTop(value: boolean): void
    closeMini(): void
    openMini(): TimerOpenMiniResult
    exportJson(ctx: ServiceContext): Promise<Result<unknown>>
    createBackup(ctx: ServiceContext): Promise<Result<unknown>>
    restoreBackup(ctx: ServiceContext): Promise<Result<unknown>>
    importJson(ctx: ServiceContext): Promise<Result<unknown>>
}

export interface ChannelHandlerDeps {
    ctx: ServiceContext
    platform: ChannelPlatformOps
    onSettingsPatched?: (settings: Settings) => void
}

export type ChannelHandler = (payload: unknown) => Promise<Result<unknown>>

export const LOCK_WHITELIST = new Set<string>([
    IPC.appBootstrap,
    IPC.appVersion,
    IPC.profileLockState,
    IPC.profileVerifyPassphrase,
    IPC.profileCreate,
    IPC.profileGet,
    IPC.backupClearAll,
    IPC.windowState,
    IPC.windowMinimize,
    IPC.windowToggleMaximize,
    IPC.windowClose,
    IPC.windowSetFullscreen,
    IPC.windowCloseMini
])

export function createChannelHandlers(deps: ChannelHandlerDeps): Record<InvokeChannel, ChannelHandler> {
    const ctx = deps.ctx
    const platform = deps.platform
    return {
        [IPC.appBootstrap]: async () => platform.appBootstrap(ctx),
        [IPC.appVersion]: async () => platform.appVersion(ctx),
        [IPC.appOpenDataDir]: async () => platform.openDataDir(ctx),
        [IPC.appOpenRulesFile]: async () => platform.openRulesFile(ctx),
        [IPC.appQuit]: async () => {
            platform.quitApp()
            return ok(undefined)
        },

        [IPC.profileGet]: async () => profileSvc.getProfile(ctx),
        [IPC.profileCreate]: async (payload) => profileSvc.createProfile(ctx, payload as CreateProfileInput),
        [IPC.profileUpdate]: async (payload) => profileSvc.updateProfile(ctx, payload as UpdateProfileInput),
        [IPC.profileSetPassphrase]: async (payload) => profileSvc.setPassphrase(ctx, payload as SetPassphraseInput),
        [IPC.profileVerifyPassphrase]: async (payload) => profileSvc.verifyPassphrase(ctx, (payload as { passphrase: string }).passphrase),
        [IPC.profileClearPassphrase]: async (payload) => {
            const input = payload as { passphrase: string; confirmText: string }
            return profileSvc.clearPassphrase(ctx, input.passphrase, input.confirmText)
        },
        [IPC.profileLockState]: async () => profileSvc.lockState(ctx),

        [IPC.settingsGet]: async () => settingsSvc.getSettings(ctx),
        [IPC.settingsPatch]: async (payload) => {
            const result = await settingsSvc.patchSettings(ctx, payload as SettingsPatch)
            if (result.ok) deps.onSettingsPatched?.(result.data)
            return result
        },
        [IPC.rulesReset]: async () => rulesSvc.resetRulesFor(ctx),

        [IPC.tagsList]: async () => tagSvc.listTags(ctx),
        [IPC.tagsCreate]: async (payload) => tagSvc.createTag(ctx, payload as CreateTagInput),
        [IPC.tagsUpdate]: async (payload) => tagSvc.updateTag(ctx, payload as UpdateTagInput),
        [IPC.tagsRemove]: async (payload) => tagSvc.removeTag(ctx, (payload as { id: string }).id),

        [IPC.eventsList]: async (payload) => eventSvc.listEvents(ctx, payload as EventListQuery),
        [IPC.eventsGet]: async (payload) => eventSvc.getEvent(ctx, (payload as { id: string }).id),
        [IPC.eventsCreate]: async (payload) => eventSvc.createEvent(ctx, payload as EventInput),
        [IPC.eventsUpdate]: async (payload) => {
            const input = payload as { id: string; input: EventInput }
            return eventSvc.updateEvent(ctx, input.id, input.input)
        },
        [IPC.eventsChangeStatus]: async (payload) => {
            const input = payload as { id: string; status: 'active' | 'paused' | 'ended' }
            return eventSvc.changeEventStatus(ctx, input.id, input.status)
        },
        [IPC.eventsRemove]: async (payload) => {
            const input = payload as { id: string; confirm: boolean }
            return eventSvc.removeEvent(ctx, input.id, input.confirm)
        },

        [IPC.instancesListByDate]: async (payload) => instanceSvc.listByDate(ctx, (payload as { businessDate: string }).businessDate),
        [IPC.instancesGenerateToday]: async () => instanceSvc.generateToday(ctx),
        [IPC.instancesSetStatus]: async (payload) => {
            const input = payload as SetInstanceStatusInput
            return instanceSvc.setInstanceStatus(ctx, input.instanceId, input.status)
        },
        [IPC.instancesBatchReschedule]: async (payload) => instanceSvc.batchReschedule(ctx, payload as BatchRescheduleInput),
        [IPC.instancesBatchArchive]: async (payload) => instanceSvc.batchArchive(ctx, payload as BatchArchiveInput),
        [IPC.instancesCopyLastWeek]: async (payload) => instanceSvc.copyLastWeek(ctx, payload as CopyLastWeekInput),

        [IPC.activitiesCheckIn]: async (payload) => activitySvc.checkIn(ctx, payload as CheckInInput),
        [IPC.activitiesList]: async (payload) => {
            const input = payload as { businessDate?: string; instanceId?: string; page: number; pageSize: number }
            let items = ctx.doc.activities.filter((item) => item.revokedAt === null)
            if (input.instanceId) items = items.filter((item) => item.instanceId === input.instanceId)
            if (input.businessDate) items = items.filter((item) => {
                const instance = item.instanceId ? ctx.instance(item.instanceId) : null
                return (instance?.businessDate ?? item.occurredAt.slice(0, 10)) === input.businessDate
            })
            const start = (input.page - 1) * input.pageSize
            return ok(items.slice(start, start + input.pageSize))
        },
        [IPC.activitiesRevoke]: async (payload) => activitySvc.revokeActivity(ctx, payload as RevokeInput),

        [IPC.timerState]: async () => timerSvc.getTimerState(ctx),
        [IPC.timerStart]: async (payload) => timerSvc.startTimer(ctx, payload as TimerStartInput),
        [IPC.timerPause]: async () => timerSvc.pauseTimer(ctx),
        [IPC.timerResume]: async () => timerSvc.resumeTimer(ctx),
        [IPC.timerFinish]: async () => timerSvc.finishTimer(ctx),
        [IPC.timerRecord]: async (payload) => {
            const input = payload as TimerRecordInput
            return timerSvc.recordTimer(ctx, input.sessionId, input.instanceId)
        },
        [IPC.timerDiscard]: async () => timerSvc.discardTimer(ctx),
        [IPC.timerOpenMini]: async () => ok(platform.openMini()),

        [IPC.diaryListMonth]: async (payload) => {
            const input = payload as { year: number; month: number }
            return diarySvc.listMonth(ctx, input.year, input.month)
        },
        [IPC.diaryListDate]: async (payload) => diarySvc.listDate(ctx, (payload as { businessDate: string }).businessDate),
        [IPC.diaryGet]: async (payload) => diarySvc.getDiary(ctx, (payload as { id: string }).id),
        [IPC.diaryCreate]: async (payload) => diarySvc.createDiary(ctx, payload as DiaryInput),
        [IPC.diaryUpdate]: async (payload) => {
            const input = payload as { id: string; input: DiaryInput }
            return diarySvc.updateDiary(ctx, input.id, input.input)
        },
        [IPC.diaryRemove]: async (payload) => {
            const input = payload as { id: string; confirm: boolean }
            return diarySvc.removeDiary(ctx, input.id, input.confirm)
        },
        [IPC.diaryGetDraft]: async (payload) => diarySvc.getDraft(ctx, (payload as DraftScope).scope),
        [IPC.diarySaveDraft]: async (payload) => {
            const input = payload as { scope: string; payload: import('@shared/types/models').DraftPayload }
            return diarySvc.saveDraft(ctx, input.scope, input.payload)
        },
        [IPC.diaryClearDraft]: async (payload) => diarySvc.clearDraft(ctx, (payload as DraftScope).scope),

        [IPC.settlementStatus]: async () => settlementSvc.settlementStatus(ctx),
        [IPC.settlementRun]: async (payload) => {
            const input = (payload ?? {}) as { businessDate?: string }
            return settlementSvc.runSettlement(ctx, input.businessDate)
        },
        [IPC.settlementSettleMissing]: async () => settlementSvc.settleMissing(ctx),

        [IPC.recordsOverview]: async (payload) => recordsSvc.overview(ctx, (payload as { businessDate: string }).businessDate),
        [IPC.recordsTrend]: async (payload) => recordsSvc.trend(ctx, payload as TrendQuery),
        [IPC.recordsArchiveDaily]: async (payload) => {
            const input = payload as ArchiveQuery
            return recordsSvc.archiveDaily(ctx, input.page, input.pageSize)
        },
        [IPC.recordsArchivePeriod]: async (payload) => recordsSvc.archivePeriod(ctx, payload as ArchivePeriodQuery),
        [IPC.recordsHistory]: async (payload) => recordsSvc.history(ctx, payload as HistoryQuery),
        [IPC.recordsDailyDetail]: async (payload) => recordsSvc.dailyDetail(ctx, (payload as { businessDate: string }).businessDate),
        [IPC.recordsSearch]: async (payload) => recordsSvc.search(ctx, (payload as { keyword: string }).keyword),

        [IPC.achievementsList]: async () => achievementSvc.getBoard(ctx),

        [IPC.insightsWeekly]: async () => insightsSvc.weeklyReport(ctx),
        [IPC.insightsHeatmap]: async (payload) => insightsSvc.yearHeatmap(ctx, (payload as { year: number }).year),
        [IPC.insightsMood]: async (payload) => insightsSvc.moodReport(ctx, (payload as { days?: number }).days ?? 30),

        [IPC.onlineStatus]: async () => onlineSvc.getStatus(ctx),
        [IPC.onlineConnect]: async (payload) => onlineSvc.connectOnline(ctx, payload as OnlineConnectInput),
        [IPC.onlineDisconnect]: async () => onlineSvc.disconnectOnline(ctx),
        [IPC.onlineRegister]: async (payload) => onlineSvc.registerOnline(ctx, payload as OnlineRegisterInput),
        [IPC.onlineRoomCreate]: async (payload) => onlineSvc.roomCreate(ctx, payload as OnlineRoomCreateInput),
        [IPC.onlineRoomJoin]: async (payload) => onlineSvc.roomJoin(ctx, payload as OnlineRoomJoinInput),
        [IPC.onlineRoomLeave]: async () => onlineSvc.roomLeave(ctx),
        [IPC.onlineRoomDissolve]: async () => onlineSvc.roomDissolve(ctx),
        [IPC.onlineSendState]: async (payload) => onlineSvc.sendState(ctx, payload as OnlineStateInput),
        [IPC.onlineShareCard]: async (payload) => onlineSvc.shareCard(ctx, payload as OnlineShareInput),
        [IPC.onlineSnapshot]: async () => onlineSvc.getSnapshot(ctx),
        [IPC.onlineFriendList]: async () => onlineSvc.friendList(ctx),
        [IPC.onlineFriendAdd]: async (payload) => onlineSvc.friendAdd(ctx, payload as OnlineFriendAddInput),
        [IPC.onlineFriendRequests]: async () => onlineSvc.friendRequests(ctx),
        [IPC.onlineFriendAccept]: async (payload) => onlineSvc.friendAccept(ctx, payload as OnlineFriendActionInput),
        [IPC.onlineFriendReject]: async (payload) => onlineSvc.friendReject(ctx, payload as OnlineFriendActionInput),
        [IPC.onlineFriendRemove]: async (payload) => onlineSvc.friendRemove(ctx, payload as OnlineFriendRemoveInput),
        [IPC.onlineFriendInvite]: async (payload) => onlineSvc.friendInvite(ctx, payload as OnlineFriendInviteInput),
        [IPC.onlineChat]: async (payload) => onlineSvc.chat(ctx, payload as OnlineChatInput),
        [IPC.onlineAnnounce]: async (payload) => onlineSvc.announce(ctx, payload as OnlineAnnounceInput),
        [IPC.onlineKick]: async (payload) => onlineSvc.kick(ctx, payload as OnlineKickInput),
        [IPC.onlineTransferHost]: async (payload) => onlineSvc.transferHost(ctx, payload as OnlineTransferHostInput),
        [IPC.onlineFocusStart]: async (payload) => onlineSvc.startFocus(ctx, payload as OnlineFocusStartInput),
        [IPC.onlineFocusStop]: async () => onlineSvc.stopFocus(ctx),
        [IPC.onlineTeamGoal]: async (payload) => onlineSvc.setTeamGoal(ctx, payload as OnlineTeamGoalInput),
        [IPC.onlineCheer]: async (payload) => onlineSvc.cheer(ctx, payload as OnlineCheerInput),
        [IPC.onlineVerdictLike]: async (payload) => onlineSvc.verdictLike(ctx, payload as OnlineVerdictLikeInput),
        [IPC.onlineVerdictConsensus]: async (payload) => onlineSvc.verdictConsensus(ctx, payload as OnlineVerdictConsensusInput),
        [IPC.onlineRoomReport]: async () => onlineSvc.requestRoomReport(ctx),

        [IPC.backupExportJson]: async () => platform.exportJson(ctx),
        [IPC.backupCreate]: async () => platform.createBackup(ctx),
        [IPC.backupRestore]: async () => platform.restoreBackup(ctx),
        [IPC.backupImportJson]: async () => platform.importJson(ctx),
        [IPC.backupClearDemo]: async (payload) => clearDemo(ctx, (payload as { confirm: boolean }).confirm),
        [IPC.backupClearAll]: async (payload) => clearAll(ctx, (payload as ClearAllInput).confirmText),

        [IPC.windowState]: async () => ok(platform.windowState()),
        [IPC.windowMinimize]: async () => {
            platform.minimize()
            return ok(undefined)
        },
        [IPC.windowToggleMaximize]: async () => ok(platform.toggleMaximize()),
        [IPC.windowClose]: async () => {
            platform.close()
            return ok(undefined)
        },
        [IPC.windowSetFullscreen]: async (payload) => ok(platform.setFullscreen((payload as { value: boolean }).value)),
        [IPC.windowSetMiniAlwaysOnTop]: async (payload) => {
            platform.setMiniAlwaysOnTop((payload as { value: boolean }).value)
            return ok(undefined)
        },
        [IPC.windowCloseMini]: async () => {
            platform.closeMini()
            return ok(undefined)
        }
    }
}