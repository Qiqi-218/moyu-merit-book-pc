import { IPC, EVENT_CHANNELS } from '@shared/ipc'
import type { MoyuApi } from '@shared/ipc'
import type { Result, ErrorCode, AppError } from '@shared/result'
import type {
    AchievementUnlock,
    DataChangedPayload,
    NavigatePayload,
    SettlementResult,
    TimerFinishResult,
    TimerState,
    TitlePromotion,
    WindowState
} from '@shared/types/dto'
import type {
    OnlineAnnounce,
    OnlineChatMessage,
    OnlineCheerBoard,
    OnlineCheerEvent,
    OnlineFocusState,
    OnlineFriendList,
    OnlineFriendInvite,
    OnlineFriendRequestEvent,
    OnlineFriendRequestList,
    OnlineHostChanged,
    OnlineMember,
    OnlineRoomReport,
    OnlineShareCard,
    OnlineSnapshot,
    OnlineStatus,
    OnlineTeamProgress,
    OnlineVerdictBoard,
    OnlineVerdictConsensus
} from '@shared/types/online'

function makeFail<T>(code: string, message: string, hint?: string): Result<T> {
    return {
        ok: false,
        error: {
            code: code as unknown as ErrorCode,
            message,
            hint,
            retryable: code === 'E_NETWORK'
        }
    }
}

function isResultBody(value: unknown): value is Result<unknown> {
    return typeof value === 'object' && value !== null && typeof (value as { ok?: unknown }).ok === 'boolean'
}

async function invoke<T>(channel: string, payload?: unknown): Promise<Result<T>> {
    let response: Response
    try {
        response = await fetch('/api/invoke', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ channel, payload })
        })
    } catch {
        return makeFail<T>('E_NETWORK', '网络连接中断，请稍后重试')
    }

    if (response.status === 401) {
        window.dispatchEvent(new CustomEvent('moyu:unauthorized'))
        return makeFail<T>('E_UNAUTHORIZED', '请先登录')
    }

    let body: unknown = null
    try {
        body = await response.json()
    } catch {
        body = null
    }
    if (isResultBody(body)) return body as Result<T>
    return makeFail<T>('E_INTERNAL', '操作没有完成，请稍后重试')
}

type Listener = (payload: unknown) => void

const listeners = new Map<string, Set<Listener>>()
const bound = new Set<string>()
let source: EventSource | null = null

function ensureSource(): EventSource {
    if (!source) source = new EventSource('/api/events')
    return source
}

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
    let set = listeners.get(channel)
    if (!set) {
        set = new Set<Listener>()
        listeners.set(channel, set)
    }
    const listener: Listener = (payload) => cb(payload as T)
    set.add(listener)

    const es = ensureSource()
    if (!bound.has(channel)) {
        bound.add(channel)
        es.addEventListener(channel, (event: Event) => {
            const message = event as MessageEvent
            let payload: unknown = null
            try {
                payload = JSON.parse(message.data)
            } catch {
                payload = null
            }
            const current = listeners.get(channel)
            if (current) {
                for (const fn of current) fn(payload)
            }
        })
    }

    return () => {
        const current = listeners.get(channel)
        if (!current) return
        current.delete(listener)
        if (current.size === 0) listeners.delete(channel)
    }
}

export const api: MoyuApi = {
    app: {
        bootstrap: () => invoke(IPC.appBootstrap),
        version: () => invoke(IPC.appVersion),
        openDataDir: () => invoke(IPC.appOpenDataDir),
        openRulesFile: () => invoke(IPC.appOpenRulesFile),
        quit: () => invoke(IPC.appQuit)
    },
    profile: {
        get: () => invoke(IPC.profileGet),
        create: (input) => invoke(IPC.profileCreate, input),
        update: (patch) => invoke(IPC.profileUpdate, patch),
        setPassphrase: (input) => invoke(IPC.profileSetPassphrase, input),
        verifyPassphrase: (input) => invoke(IPC.profileVerifyPassphrase, input),
        clearPassphrase: (input) => invoke(IPC.profileClearPassphrase, input),
        lockState: () => invoke(IPC.profileLockState)
    },
    settings: {
        get: () => invoke(IPC.settingsGet),
        patch: (patch) => invoke(IPC.settingsPatch, patch)
    },
    rules: {
        reset: () => invoke(IPC.rulesReset)
    },
    tags: {
        list: () => invoke(IPC.tagsList),
        create: (input) => invoke(IPC.tagsCreate, input),
        update: (input) => invoke(IPC.tagsUpdate, input),
        remove: (id) => invoke(IPC.tagsRemove, { id })
    },
    events: {
        list: (query) => invoke(IPC.eventsList, query),
        get: (id) => invoke(IPC.eventsGet, { id }),
        create: (input) => invoke(IPC.eventsCreate, input),
        update: (id, input) => invoke(IPC.eventsUpdate, { id, input }),
        changeStatus: (id, status) => invoke(IPC.eventsChangeStatus, { id, status }),
        remove: (id, confirm) => invoke(IPC.eventsRemove, { id, confirm })
    },
    instances: {
        listByDate: (businessDate) => invoke(IPC.instancesListByDate, { businessDate }),
        generateToday: () => invoke(IPC.instancesGenerateToday),
        setStatus: (input) => invoke(IPC.instancesSetStatus, input),
        batchReschedule: (input) => invoke(IPC.instancesBatchReschedule, input),
        batchArchive: (input) => invoke(IPC.instancesBatchArchive, input),
        copyLastWeek: (input) => invoke(IPC.instancesCopyLastWeek, input)
    },
    activities: {
        checkIn: (input) => invoke(IPC.activitiesCheckIn, input),
        list: (query) => invoke(IPC.activitiesList, query),
        revoke: (input) => invoke(IPC.activitiesRevoke, input)
    },
    timer: {
        state: () => invoke(IPC.timerState),
        start: (input) => invoke(IPC.timerStart, input),
        pause: () => invoke(IPC.timerPause),
        resume: () => invoke(IPC.timerResume),
        finish: () => invoke(IPC.timerFinish),
        record: (input) => invoke(IPC.timerRecord, input),
        discard: () => invoke(IPC.timerDiscard),
        openMini: () => invoke(IPC.timerOpenMini)
    },
    diary: {
        listMonth: (input) => invoke(IPC.diaryListMonth, input),
        listDate: (businessDate) => invoke(IPC.diaryListDate, { businessDate }),
        get: (id) => invoke(IPC.diaryGet, { id }),
        create: (input) => invoke(IPC.diaryCreate, input),
        update: (id, input) => invoke(IPC.diaryUpdate, { id, input }),
        remove: (id, confirm) => invoke(IPC.diaryRemove, { id, confirm }),
        getDraft: (scope) => invoke(IPC.diaryGetDraft, scope),
        saveDraft: (scope, payload) => invoke(IPC.diarySaveDraft, { scope, payload }),
        clearDraft: (scope) => invoke(IPC.diaryClearDraft, scope)
    },
    settlement: {
        status: () => invoke(IPC.settlementStatus),
        run: (input) => invoke(IPC.settlementRun, input ?? {}),
        settleMissing: () => invoke(IPC.settlementSettleMissing)
    },
    records: {
        overview: (input) => invoke(IPC.recordsOverview, input),
        trend: (input) => invoke(IPC.recordsTrend, input),
        archiveDaily: (input) => invoke(IPC.recordsArchiveDaily, input),
        archivePeriod: (input) => invoke(IPC.recordsArchivePeriod, input),
        history: (input) => invoke(IPC.recordsHistory, input),
        dailyDetail: (businessDate) => invoke(IPC.recordsDailyDetail, { businessDate }),
        search: (keyword) => invoke(IPC.recordsSearch, { keyword })
    },
    achievements: {
        list: () => invoke(IPC.achievementsList)
    },
    insights: {
        weekly: () => invoke(IPC.insightsWeekly),
        heatmap: (year) => invoke(IPC.insightsHeatmap, { year }),
        mood: (days) => invoke(IPC.insightsMood, { days })
    },
    backup: {
        exportJson: () => invoke(IPC.backupExportJson),
        create: () => invoke(IPC.backupCreate),
        restore: () => invoke(IPC.backupRestore),
        importJson: () => invoke(IPC.backupImportJson),
        clearDemo: (confirm) => invoke(IPC.backupClearDemo, { confirm }),
        clearAll: (input) => invoke(IPC.backupClearAll, input)
    },
    window: {
        state: () => invoke(IPC.windowState),
        minimize: () => invoke(IPC.windowMinimize),
        toggleMaximize: () => invoke(IPC.windowToggleMaximize),
        close: () => invoke(IPC.windowClose),
        setFullscreen: (value) => invoke(IPC.windowSetFullscreen, { value }),
        setMiniAlwaysOnTop: (value) => invoke(IPC.windowSetMiniAlwaysOnTop, { value }),
        closeMini: () => invoke(IPC.windowCloseMini)
    },
    online: {
        status: () => invoke(IPC.onlineStatus),
        connect: (input) => invoke(IPC.onlineConnect, input),
        disconnect: () => invoke(IPC.onlineDisconnect),
        register: (input) => invoke(IPC.onlineRegister, input),
        roomCreate: (input) => invoke(IPC.onlineRoomCreate, input),
        roomJoin: (input) => invoke(IPC.onlineRoomJoin, input),
        roomLeave: () => invoke(IPC.onlineRoomLeave),
        roomDissolve: () => invoke(IPC.onlineRoomDissolve),
        sendState: (input) => invoke(IPC.onlineSendState, input),
        shareCard: (input) => invoke(IPC.onlineShareCard, input),
        snapshot: () => invoke(IPC.onlineSnapshot),
        friendList: () => invoke(IPC.onlineFriendList),
        friendAdd: (input) => invoke(IPC.onlineFriendAdd, input),
        friendRequests: () => invoke(IPC.onlineFriendRequests),
        friendAccept: (input) => invoke(IPC.onlineFriendAccept, input),
        friendReject: (input) => invoke(IPC.onlineFriendReject, input),
        friendRemove: (input) => invoke(IPC.onlineFriendRemove, input),
        friendInvite: (input) => invoke(IPC.onlineFriendInvite, input),
        chat: (input) => invoke(IPC.onlineChat, input),
        announce: (input) => invoke(IPC.onlineAnnounce, input),
        kick: (input) => invoke(IPC.onlineKick, input),
        transferHost: (input) => invoke(IPC.onlineTransferHost, input),
        startFocus: (input) => invoke(IPC.onlineFocusStart, input),
        stopFocus: () => invoke(IPC.onlineFocusStop),
        setTeamGoal: (input) => invoke(IPC.onlineTeamGoal, input),
        cheer: (input) => invoke(IPC.onlineCheer, input),
        verdictLike: (input) => invoke(IPC.onlineVerdictLike, input),
        verdictConsensus: (input) => invoke(IPC.onlineVerdictConsensus, input),
        requestRoomReport: () => invoke(IPC.onlineRoomReport)
    },
    on: {
        dataChanged: (cb) => subscribe<DataChangedPayload>(EVENT_CHANNELS.dataChanged, cb),
        timerState: (cb) => subscribe<TimerState>(EVENT_CHANNELS.timerState, cb),
        timerFinished: (cb) => subscribe<TimerFinishResult>(EVENT_CHANNELS.timerFinished, cb),
        settlementCompleted: (cb) => subscribe<SettlementResult>(EVENT_CHANNELS.settlementCompleted, cb),
        titlePromoted: (cb) => subscribe<TitlePromotion>(EVENT_CHANNELS.titlePromoted, cb),
        achievementUnlocked: (cb) => subscribe<AchievementUnlock[]>(EVENT_CHANNELS.achievementUnlocked, cb),
        navigate: (cb) => subscribe<NavigatePayload>(EVENT_CHANNELS.navigate, cb),
        quickNote: (cb) => subscribe<void>(EVENT_CHANNELS.quickNote, cb),
        reminderReview: (cb) => subscribe<void>(EVENT_CHANNELS.reminderReview, cb),
        onlineStatus: (cb) => subscribe<OnlineStatus>(EVENT_CHANNELS.onlineStatus, cb),
        onlineSnapshot: (cb) => subscribe<OnlineSnapshot>(EVENT_CHANNELS.onlineSnapshot, cb),
        onlinePeerState: (cb) => subscribe<OnlineMember>(EVENT_CHANNELS.onlinePeerState, cb),
        onlineShare: (cb) => subscribe<OnlineShareCard>(EVENT_CHANNELS.onlineShare, cb),
        onlineDissolved: (cb) => subscribe<{ roomCode: string; reason: string }>(EVENT_CHANNELS.onlineDissolved, cb),
        onlineError: (cb) => subscribe<{ code: string; message: string }>(EVENT_CHANNELS.onlineError, cb),
        onlineFriends: (cb) => subscribe<OnlineFriendList>(EVENT_CHANNELS.onlineFriends, cb),
        onlineFriendRequest: (cb) => subscribe<OnlineFriendRequestEvent>(EVENT_CHANNELS.onlineFriendRequest, cb),
        onlineFriendRequestsChanged: (cb) => subscribe<OnlineFriendRequestList>(EVENT_CHANNELS.onlineFriendRequestsChanged, cb),
        onlineFriendInvite: (cb) => subscribe<OnlineFriendInvite>(EVENT_CHANNELS.onlineFriendInvite, cb),
        onlineChat: (cb) => subscribe<OnlineChatMessage>(EVENT_CHANNELS.onlineChat, cb),
        onlineAnnounce: (cb) => subscribe<OnlineAnnounce>(EVENT_CHANNELS.onlineAnnounce, cb),
        onlineKicked: (cb) => subscribe<{ roomCode: string }>(EVENT_CHANNELS.onlineKicked, cb),
        onlineHostChanged: (cb) => subscribe<OnlineHostChanged>(EVENT_CHANNELS.onlineHostChanged, cb),
        onlineFocusState: (cb) => subscribe<OnlineFocusState>(EVENT_CHANNELS.onlineFocusState, cb),
        onlineTeamProgress: (cb) => subscribe<OnlineTeamProgress>(EVENT_CHANNELS.onlineTeamProgress, cb),
        onlineCheer: (cb) => subscribe<OnlineCheerEvent>(EVENT_CHANNELS.onlineCheer, cb),
        onlineCheerBoard: (cb) => subscribe<OnlineCheerBoard>(EVENT_CHANNELS.onlineCheerBoard, cb),
        onlineVerdictBoard: (cb) => subscribe<OnlineVerdictBoard>(EVENT_CHANNELS.onlineVerdictBoard, cb),
        onlineVerdictConsensus: (cb) => subscribe<OnlineVerdictConsensus>(EVENT_CHANNELS.onlineVerdictConsensus, cb),
        onlineRoomReport: (cb) => subscribe<OnlineRoomReport>(EVENT_CHANNELS.onlineRoomReport, cb),
        windowState: (cb) => subscribe<WindowState>(EVENT_CHANNELS.windowState, cb),
        error: (cb) => subscribe<AppError>(EVENT_CHANNELS.error, cb)
    }
}

export function createWebApi(): MoyuApi {
    return api
}