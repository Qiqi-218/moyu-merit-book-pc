import { randomUUID } from 'node:crypto'
import { ok, fail } from '@shared/result'
import type { Result } from '@shared/result'
import { EVENT_CHANNELS } from '@shared/ipc'
import type {
    OnlineBoardRow,
    OnlineConnectInput,
    OnlineMember,
    OnlineRegisterInput,
    OnlineRoomCreateInput,
    OnlineRoomJoinInput,
    OnlineShareCard,
    OnlineShareInput,
    OnlineSnapshot,
    OnlineStateInput,
    OnlineStatus,
    OnlineFriend,
    OnlineFriendList,
    OnlineFriendAddInput,
    OnlineFriendRemoveInput,
    OnlineFriendInviteInput,
    OnlineFriendInvite,
    OnlineChatMessage,
    OnlineAnnounce,

    OnlineChatInput,
    OnlineAnnounceInput,
    OnlineKickInput,
    OnlineTransferHostInput,
    OnlineFocusState,
    OnlineTeamProgress,
    OnlineFocusStartInput,
    OnlineTeamGoalInput,
    OnlineCheerInput,
    OnlineCheerRow,
    OnlineVerdictCard,
    OnlineVerdictConsensus,
    OnlineVerdictLikeInput,
    OnlineVerdictConsensusInput,
    OnlineRoomReport
} from '@shared/types/online'
import type { ServiceContext } from '../services/context'
import { OnlineClient } from './onlineClient'

const MEMBER_STATUS = ['online', 'focus', 'rest', 'away', 'offline']

export function sanitizeMember(raw: Record<string, unknown>): OnlineMember | null {
    if (typeof raw.deviceId !== 'string' || raw.deviceId.length < 1 || raw.deviceId.length > 128) return null
    const status = typeof raw.status === 'string' && MEMBER_STATUS.includes(raw.status) ? (raw.status as OnlineMember['status']) : 'online'
    return {
        deviceId: raw.deviceId,
        name: typeof raw.name === 'string' ? raw.name.slice(0, 64) : '修行者',
        seal: typeof raw.seal === 'string' ? raw.seal.slice(0, 32) : null,
        titleM: typeof raw.titleM === 'string' ? raw.titleM.slice(0, 32) : null,
        titleF: typeof raw.titleF === 'string' ? raw.titleF.slice(0, 32) : null,
        status,
        deltaM: typeof raw.deltaM === 'number' && Number.isFinite(raw.deltaM) ? raw.deltaM : 0,
        deltaF: typeof raw.deltaF === 'number' && Number.isFinite(raw.deltaF) ? raw.deltaF : 0
    }
}

export function sanitizeCard(raw: Record<string, unknown>): OnlineShareCard | null {
    if (typeof raw.deviceId !== 'string' || raw.deviceId.length < 1) return null
    const verdictText = typeof raw.verdictText === 'string' ? raw.verdictText.slice(0, 500) : ''
    if (!verdictText) return null
    return {
        deviceId: raw.deviceId,
        name: typeof raw.name === 'string' ? raw.name.slice(0, 64) : '修行者',
        seal: typeof raw.seal === 'string' ? raw.seal.slice(0, 32) : null,
        titleM: typeof raw.titleM === 'string' ? raw.titleM.slice(0, 32) : null,
        titleF: typeof raw.titleF === 'string' ? raw.titleF.slice(0, 32) : null,
        verdictText,
        createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now()
    }
}

interface OnlineCache {
    state: OnlineStatus['state']
    serverUrl: string
    friendCode: string
    deviceId: string
    roomCode: string | null
    isHost: boolean
    error: string
    members: OnlineMember[]
    board: OnlineBoardRow[]
    cards: OnlineShareCard[]
    friends: OnlineFriend[]
    friendInvite: OnlineFriendInvite | null
    chatMessages: OnlineChatMessage[]
    announce: OnlineAnnounce | null
    hostDeviceId: string | null
    focus: OnlineFocusState | null
    team: OnlineTeamProgress | null
    cheers: OnlineCheerRow[]
    verdicts: OnlineVerdictCard[]
    consensus: OnlineVerdictConsensus | null
    report: OnlineRoomReport | null
}

const cache: OnlineCache = {
    state: 'offline',
    serverUrl: '',
    friendCode: '',
    deviceId: '',
    roomCode: null,
    isHost: false,
    error: '',
    members: [],
    board: [],
    cards: [],
    friends: [],
    friendInvite: null,
    chatMessages: [],
    announce: null,
    hostDeviceId: null,
    focus: null,
    team: null,
    cheers: [],
    verdicts: [],
    consensus: null,
    report: null
}

let client: OnlineClient | null = null

function statusOf(): OnlineStatus {
    return {
        state: cache.state,
        serverUrl: cache.serverUrl,
        friendCode: cache.friendCode,
        deviceId: cache.deviceId,
        roomCode: cache.roomCode,
        isHost: cache.isHost,
        error: cache.error
    }
}

function snapshotOf(): OnlineSnapshot {
    return { status: statusOf(), members: [...cache.members], board: [...cache.board], cards: [...cache.cards] }
}

function emitStatus(ctx: ServiceContext): void {
    ctx.send(EVENT_CHANNELS.onlineStatus, statusOf())
}

function emitSnapshot(ctx: ServiceContext): void {
    ctx.send(EVENT_CHANNELS.onlineSnapshot, snapshotOf())
}

function syncIdentity(ctx: ServiceContext): { deviceId: string; friendCode: string } {
    const settings = ctx.doc.settings
    let deviceId = settings.onlineDeviceId ?? ''
    let friendCode = settings.onlineFriendCode ?? ''
    let changed = false
    if (!deviceId) {
        deviceId = randomUUID()
        changed = true
    }
    if (!friendCode) {
        friendCode = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()
        changed = true
    }
    cache.deviceId = deviceId
    cache.friendCode = friendCode
    if (changed) {
        void ctx.commit((draft) => {
            draft.settings.onlineDeviceId = deviceId
            draft.settings.onlineFriendCode = friendCode
        })
    }
    return { deviceId, friendCode }
}

function selfProfile(ctx: ServiceContext): { name: string; seal: string | null } {
    const profile = ctx.doc.profile
    return { name: profile?.nickname ?? '修行者', seal: profile ? `seed-${profile.avatarSeed}` : null }
}

function selfTitles(ctx: ServiceContext): { titleM: string; titleF: string } {
    const titles = ctx.titles()
    return { titleM: titles.mindfulness.name, titleF: titles.freedom.name }
}

function rebuildMembers(): void {
    cache.members = cache.board.map((row) => ({ ...row }))
}

function sortBoard(): void {
    cache.board.sort((a, b) => b.deltaM - a.deltaM || b.deltaF - a.deltaF || a.name.localeCompare(b.name))
}

function autoRegister(ctx: ServiceContext): void {
    if (!client) return
    const { deviceId, friendCode } = syncIdentity(ctx)
    const { name, seal } = selfProfile(ctx)
    const payload: Record<string, unknown> = { deviceId, name, friendCode }
    if (seal) payload.seal = seal
    client.send('hello', payload)
}

function handleMessage(ctx: ServiceContext, type: string, payload: Record<string, unknown>): void {
    switch (type) {
        case 'welcome':
            cache.state = 'connected'
            cache.error = ''
            emitStatus(ctx)
            autoRegister(ctx)
            break
        case 'roster': {
            const members = Array.isArray(payload.members) ? payload.members : []
            const ids = members
                .map((item) => (item && typeof item === 'object' ? (item as { deviceId?: unknown }).deviceId : null))
                .filter((id): id is string => typeof id === 'string')
            if (typeof payload.roomCode === 'string') cache.roomCode = payload.roomCode
            if (ids.length === 0) {
                cache.board = []
            } else {
                cache.board = cache.board.filter((row) => ids.includes(row.deviceId))
            }
            rebuildMembers()
            emitStatus(ctx)
            emitSnapshot(ctx)
            break
        }
        case 'board': {
            const rows = Array.isArray(payload.rows) ? payload.rows : []
            const sanitized = rows
                .map((row) => (row && typeof row === 'object' ? sanitizeMember(row as Record<string, unknown>) : null))
                .filter((row): row is OnlineMember => row !== null)
            cache.board = sanitized
            sortBoard()
            rebuildMembers()
            emitSnapshot(ctx)
            break
        }
        case 'peer-state': {
            const row = sanitizeMember(payload)
            if (row) {
                const existing = cache.board.find((item) => item.deviceId === row.deviceId)
                if (existing) Object.assign(existing, row)
                else cache.board.push(row)
                sortBoard()
                rebuildMembers()
                ctx.send(EVENT_CHANNELS.onlinePeerState, row)
                emitSnapshot(ctx)
            }
            break
        }
        case 'share-card': {
            const card = sanitizeCard(payload)
            if (card) {
                cache.cards = [card, ...cache.cards.filter((item) => item.deviceId !== card.deviceId)].slice(0, 20)
                ctx.send(EVENT_CHANNELS.onlineShare, card)
                emitSnapshot(ctx)
            }
            break
        }
        case 'room-dissolved':
            cache.roomCode = null
            cache.isHost = false
            cache.members = []
            cache.board = []
            cache.cards = []
            ctx.send(EVENT_CHANNELS.onlineDissolved, payload)
            emitStatus(ctx)
            emitSnapshot(ctx)
            break
        case 'friend-list': {
            const list = Array.isArray(payload.friends) ? payload.friends : []
            cache.friends = list
                .map((item) => (item && typeof item === 'object' ? sanitizeMember(item as Record<string, unknown>) : null))
                .filter((item): item is OnlineMember => item !== null)
            ctx.send(EVENT_CHANNELS.onlineFriends, { friends: cache.friends })
            break
        }
        case 'friend-invite':
            cache.friendInvite = {
                fromDeviceId: String(payload.fromDeviceId ?? ''),
                fromName: String(payload.fromName ?? '道友'),
                roomCode: String(payload.roomCode ?? '')
            }
            ctx.send(EVENT_CHANNELS.onlineFriendInvite, cache.friendInvite)
            break
        case 'chat': {
            if (typeof payload.text === 'string') {
                const message: OnlineChatMessage = {
                    deviceId: String(payload.deviceId ?? ''),
                    name: String(payload.name ?? '道友'),
                    text: payload.text.slice(0, 500),
                    at: Number(payload.at ?? Date.now())
                }
                cache.chatMessages = [...cache.chatMessages, message].slice(-100)
                ctx.send(EVENT_CHANNELS.onlineChat, message)
            }
            break
        }
        case 'announce':
            cache.announce = { text: String(payload.text ?? '').slice(0, 200), fromName: String(payload.fromName ?? '房主') }
            ctx.send(EVENT_CHANNELS.onlineAnnounce, cache.announce)
            break
        case 'kicked':
            resetRoomState()
            ctx.send(EVENT_CHANNELS.onlineKicked, { roomCode: String(payload.roomCode ?? '') })
            emitStatus(ctx)
            emitSnapshot(ctx)
            break
        case 'host-changed':
            cache.hostDeviceId = String(payload.hostDeviceId ?? '')
            ctx.send(EVENT_CHANNELS.onlineHostChanged, { hostDeviceId: cache.hostDeviceId })
            break
        case 'focus-state':
            cache.focus = {
                active: Boolean(payload.active),
                startedAt: Number(payload.startedAt ?? 0),
                plannedSeconds: Number(payload.plannedSeconds ?? 0),
                byName: String(payload.byName ?? '')
            }
            ctx.send(EVENT_CHANNELS.onlineFocusState, cache.focus)
            break
        case 'team-progress':
            cache.team = { totalMinutes: Number(payload.totalMinutes ?? 0), targetMinutes: Number(payload.targetMinutes ?? 0) }
            ctx.send(EVENT_CHANNELS.onlineTeamProgress, cache.team)
            break
        case 'cheer':
            ctx.send(EVENT_CHANNELS.onlineCheer, {
                fromDeviceId: String(payload.fromDeviceId ?? ''),
                fromName: String(payload.fromName ?? '道友'),
                toDeviceId: String(payload.toDeviceId ?? ''),
                kind: payload.kind === 'flower' ? 'flower' : 'like',
                combo: Number(payload.combo ?? 0)
            })
            break
        case 'cheer-board': {
            const rows = Array.isArray(payload.rows) ? payload.rows : []
            cache.cheers = rows.map((item) => {
                const row = item as Record<string, unknown>
                return {
                    deviceId: String(row.deviceId ?? ''),
                    name: String(row.name ?? '修行者'),
                    likes: Number(row.likes ?? 0),
                    flowers: Number(row.flowers ?? 0),
                    combo: Number(row.combo ?? 0)
                }
            })
            ctx.send(EVENT_CHANNELS.onlineCheerBoard, { rows: cache.cheers })
            break
        }
        case 'verdict-board': {
            const cards = Array.isArray(payload.cards) ? payload.cards : []
            cache.verdicts = cards.map((item) => {
                const row = item as Record<string, unknown>
                return {
                    cardId: String(row.cardId ?? ''),
                    deviceId: String(row.deviceId ?? ''),
                    name: String(row.name ?? '修行者'),
                    titleM: typeof row.titleM === 'string' ? row.titleM : null,
                    titleF: typeof row.titleF === 'string' ? row.titleF : null,
                    verdictText: String(row.verdictText ?? ''),
                    createdAt: Number(row.createdAt ?? 0),
                    likes: Number(row.likes ?? 0)
                }
            })
            ctx.send(EVENT_CHANNELS.onlineVerdictBoard, { cards: cache.verdicts })
            break
        }
        case 'verdict-consensus':
            cache.consensus = { cardId: String(payload.cardId ?? ''), verdictText: String(payload.verdictText ?? ''), byName: String(payload.byName ?? '房主') }
            ctx.send(EVENT_CHANNELS.onlineVerdictConsensus, cache.consensus)
            break
        case 'room-report': {
            const membersRaw = Array.isArray(payload.members) ? payload.members : []
            const cheerTop = payload.cheerTop && typeof payload.cheerTop === 'object' ? (payload.cheerTop as Record<string, unknown>) : null
            cache.report = {
                members: membersRaw.map((item) => {
                    const row = item as Record<string, unknown>
                    return {
                        deviceId: String(row.deviceId ?? ''),
                        name: String(row.name ?? '修行者'),
                        titleM: typeof row.titleM === 'string' ? row.titleM : null,
                        titleF: typeof row.titleF === 'string' ? row.titleF : null,
                        deltaM: Number(row.deltaM ?? 0),
                        deltaF: Number(row.deltaF ?? 0),
                        status: String(row.status ?? 'online')
                    }
                }),
                totalM: Number(payload.totalM ?? 0),
                totalF: Number(payload.totalF ?? 0),
                teamMinutes: Number(payload.teamMinutes ?? 0),
                teamTarget: Number(payload.teamTarget ?? 0),
                cheerTop: cheerTop ? { name: String(cheerTop.name ?? ''), total: Number(cheerTop.total ?? 0) } : null,
                verdictCount: Number(payload.verdictCount ?? 0)
            }
            ctx.send(EVENT_CHANNELS.onlineRoomReport, cache.report)
            break
        }
        case 'error':
            cache.error = String(payload.message ?? payload.code ?? '联机错误')
            ctx.send(EVENT_CHANNELS.onlineError, { code: String(payload.code ?? ''), message: cache.error })
            emitStatus(ctx)
            break
        default:
            break
    }
}

function resetRoomState(): void {
    cache.roomCode = null
    cache.isHost = false
    cache.members = []
    cache.board = []
    cache.cards = []
    cache.chatMessages = []
    cache.announce = null
    cache.hostDeviceId = null
    cache.focus = null
    cache.team = null
    cache.cheers = []
    cache.verdicts = []
    cache.consensus = null
    cache.report = null
}

export function getStatus(ctx: ServiceContext): Result<OnlineStatus> {
    if (!cache.serverUrl) cache.serverUrl = ctx.doc.settings.onlineServerUrl ?? ''
    if (!cache.deviceId) syncIdentity(ctx)
    return ok(statusOf())
}

export function getSnapshot(ctx: ServiceContext): Result<OnlineSnapshot> {
    getStatus(ctx)
    return ok(snapshotOf())
}

export function connectOnline(ctx: ServiceContext, input: OnlineConnectInput): Result<OnlineStatus> {
    const serverUrl = (input.serverUrl ?? '').trim()
    if (!serverUrl) return fail('E_VALIDATION', '服务器地址不能为空')
    syncIdentity(ctx)
    cache.serverUrl = serverUrl
    cache.state = 'connecting'
    cache.error = ''
    void ctx.commit((draft) => {
        draft.settings.onlineEnabled = true
        draft.settings.onlineServerUrl = serverUrl
    })
    if (client) client.disconnect()
    client = new OnlineClient({
        onState: (state, detail) => {
            cache.state = state
            if (detail) cache.error = detail
            if (state === 'offline' && !detail) cache.error = ''
            emitStatus(ctx)
            if (state === 'connected') autoRegister(ctx)
        },
        onMessage: (type, payload) => handleMessage(ctx, type, payload)
    })
    client.connect(serverUrl)
    emitStatus(ctx)
    return ok(statusOf())
}

export function disconnectOnline(ctx: ServiceContext): Result<OnlineStatus> {
    if (client) {
        if (cache.roomCode && client.isOpen()) client.send('room-leave', {})
        client.disconnect()
    }
    client = null
    cache.state = 'offline'
    resetRoomState()
    cache.error = ''
    void ctx.commit((draft) => {
        draft.settings.onlineEnabled = false
    })
    emitStatus(ctx)
    emitSnapshot(ctx)
    return ok(statusOf())
}

export function registerOnline(ctx: ServiceContext, input: OnlineRegisterInput): Result<OnlineStatus> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    const { deviceId } = syncIdentity(ctx)
    if (input.friendCode) cache.friendCode = input.friendCode
    if (input.friendCode) {
        void ctx.commit((draft) => {
            draft.settings.onlineFriendCode = input.friendCode
        })
    }
    const payload: Record<string, unknown> = { deviceId, name: input.name, friendCode: input.friendCode }
    if (input.seal) payload.seal = input.seal
    client.send('hello', payload)
    return ok(statusOf())
}

export function roomCreate(ctx: ServiceContext, input: OnlineRoomCreateInput): Result<OnlineStatus> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    const payload: Record<string, unknown> = {}
    if (input.passphrase) payload.passphrase = input.passphrase
    client.send('room-create', payload)
    cache.isHost = true
    return ok(statusOf())
}

export function roomJoin(ctx: ServiceContext, input: OnlineRoomJoinInput): Result<OnlineStatus> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    const roomCode = (input.roomCode ?? '').trim().toUpperCase()
    if (!roomCode) return fail('E_VALIDATION', '房间码不能为空')
    const payload: Record<string, unknown> = { roomCode }
    if (input.passphrase) payload.passphrase = input.passphrase
    client.send('room-join', payload)
    cache.isHost = false
    return ok(statusOf())
}

export function roomLeave(ctx: ServiceContext): Result<OnlineStatus> {
    if (client) client.send('room-leave', {})
    resetRoomState()
    emitStatus(ctx)
    emitSnapshot(ctx)
    return ok(statusOf())
}

export function roomDissolve(ctx: ServiceContext): Result<OnlineStatus> {
    if (client) client.send('room-leave', { dissolve: true })
    resetRoomState()
    emitStatus(ctx)
    emitSnapshot(ctx)
    return ok(statusOf())
}

export function sendState(ctx: ServiceContext, input: OnlineStateInput): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    const { deviceId } = syncIdentity(ctx)
    const { name, seal } = selfProfile(ctx)
    const { titleM, titleF } = selfTitles(ctx)
    const net = ctx.dayNet(ctx.today())
    const payload: Record<string, unknown> = {
        deviceId,
        name,
        titleM: input.titleM ?? titleM,
        titleF: input.titleF ?? titleF,
        status: input.status,
        deltaM: Number.isFinite(input.deltaM) ? input.deltaM : net.mindfulness,
        deltaF: Number.isFinite(input.deltaF) ? input.deltaF : net.freedom
    }
    if (seal) payload.seal = seal
    client.send('peer-state', payload)
    return ok(undefined)
}

export function shareCard(ctx: ServiceContext, input: OnlineShareInput): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    const { name, seal } = selfProfile(ctx)
    const { titleM, titleF } = selfTitles(ctx)
    const verdictText = (input.verdictText ?? '').trim()
    if (!verdictText) return fail('E_VALIDATION', '判词内容为空')
    const payload: Record<string, unknown> = { name, titleM, titleF, verdictText }
    if (seal) payload.seal = seal
    client.send('share-card', payload)
    return ok(undefined)
}

export function getFriends(_ctx: ServiceContext): Result<OnlineFriendList> {
    return ok({ friends: [...cache.friends] })
}

export function friendList(_ctx: ServiceContext): Result<OnlineFriendList> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    client.send('friend-list', {})
    return ok({ friends: [...cache.friends] })
}

export function friendAdd(_ctx: ServiceContext, input: OnlineFriendAddInput): Result<OnlineFriendList> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    const friendCode = (input.friendCode ?? '').trim()
    if (!friendCode) return fail('E_VALIDATION', '好友码不能为空')
    client.send('friend-add', { friendCode })
    return ok({ friends: [...cache.friends] })
}

export function friendRemove(_ctx: ServiceContext, input: OnlineFriendRemoveInput): Result<OnlineFriendList> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    client.send('friend-remove', { deviceId: input.deviceId })
    return ok({ friends: [...cache.friends] })
}

export function friendInvite(_ctx: ServiceContext, input: OnlineFriendInviteInput): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    const roomCode = input.roomCode ?? cache.roomCode ?? ''
    if (!roomCode) return fail('E_CONFLICT', '尚未进入房间，无法邀请')
    client.send('friend-invite', { toDeviceId: input.toDeviceId, roomCode })
    return ok(undefined)
}

export function chat(_ctx: ServiceContext, input: OnlineChatInput): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    const text = (input.text ?? '').trim()
    if (!text) return fail('E_VALIDATION', '消息不能为空')
    client.send('chat', { text })
    return ok(undefined)
}

export function announce(_ctx: ServiceContext, input: OnlineAnnounceInput): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    client.send('announce', { text: (input.text ?? '').slice(0, 200) })
    return ok(undefined)
}

export function kick(_ctx: ServiceContext, input: OnlineKickInput): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    client.send('kick', { deviceId: input.deviceId })
    return ok(undefined)
}

export function transferHost(_ctx: ServiceContext, input: OnlineTransferHostInput): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    client.send('transfer-host', { deviceId: input.deviceId })
    return ok(undefined)
}

export function startFocus(_ctx: ServiceContext, input: OnlineFocusStartInput): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    client.send('focus-start', { plannedMinutes: input.plannedMinutes })
    return ok(undefined)
}

export function stopFocus(_ctx: ServiceContext): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    client.send('focus-stop', {})
    return ok(undefined)
}

export function setTeamGoal(_ctx: ServiceContext, input: OnlineTeamGoalInput): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    client.send('team-goal', { targetMinutes: input.targetMinutes })
    return ok(undefined)
}

export function cheer(_ctx: ServiceContext, input: OnlineCheerInput): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    client.send('cheer', { toDeviceId: input.toDeviceId, kind: input.kind })
    return ok(undefined)
}

export function verdictLike(_ctx: ServiceContext, input: OnlineVerdictLikeInput): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    client.send('verdict-like', { cardId: input.cardId })
    return ok(undefined)
}

export function verdictConsensus(_ctx: ServiceContext, input: OnlineVerdictConsensusInput): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    client.send('verdict-consensus', { cardId: input.cardId })
    return ok(undefined)
}

export function requestRoomReport(_ctx: ServiceContext): Result<void> {
    if (!client || !client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
    client.send('room-report-request', {})
    return ok(undefined)
}

export function shutdownOnline(): void {
    if (client) client.disconnect()
    client = null
    cache.state = 'offline'
    resetRoomState()
}