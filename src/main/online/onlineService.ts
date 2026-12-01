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
    OnlineFriendRequest,
    OnlineFriendRequestList,
    OnlineFriendActionInput,
    OnlineFriendRequestEvent,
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

// 好友列表项：在成员白名单基础上补充 online 与 friendCode（不合法时置 false / ''）
export function sanitizeFriend(raw: Record<string, unknown>): OnlineFriend | null {
    if (typeof raw.deviceId !== 'string' || raw.deviceId.length < 1 || raw.deviceId.length > 128) return null
    const status = typeof raw.status === 'string' && MEMBER_STATUS.includes(raw.status) ? (raw.status as OnlineFriend['status']) : 'offline'
    return {
        deviceId: raw.deviceId,
        name: typeof raw.name === 'string' ? raw.name.slice(0, 64) : '修行者',
        seal: typeof raw.seal === 'string' ? raw.seal.slice(0, 32) : null,
        titleM: typeof raw.titleM === 'string' ? raw.titleM.slice(0, 32) : null,
        titleF: typeof raw.titleF === 'string' ? raw.titleF.slice(0, 32) : null,
        status,
        online: typeof raw.online === 'boolean' ? raw.online : false,
        friendCode: typeof raw.friendCode === 'string' ? raw.friendCode.slice(0, 32) : ''
    }
}

// 好友申请项白名单解析（字段与中继 friend-request-list 一致）
export function sanitizeFriendRequest(raw: Record<string, unknown>): OnlineFriendRequest | null {
    if (typeof raw.fromDeviceId !== 'string' || raw.fromDeviceId.length < 1 || raw.fromDeviceId.length > 128) return null
    return {
        fromDeviceId: raw.fromDeviceId,
        name: typeof raw.name === 'string' ? raw.name.slice(0, 64) : '修行者',
        seal: typeof raw.seal === 'string' ? raw.seal.slice(0, 32) : null,
        titleM: typeof raw.titleM === 'string' ? raw.titleM.slice(0, 32) : null,
        titleF: typeof raw.titleF === 'string' ? raw.titleF.slice(0, 32) : null,
        friendCode: typeof raw.friendCode === 'string' ? raw.friendCode.slice(0, 32) : '',
        createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
        updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0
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
    rosterIds: string[]
    board: OnlineBoardRow[]
    cards: OnlineShareCard[]
    friends: OnlineFriend[]
    friendRequests: OnlineFriendRequest[]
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

function createEmptyCache(): OnlineCache {
    return {
        state: 'offline',
        serverUrl: '',
        friendCode: '',
        deviceId: '',
        roomCode: null,
        isHost: false,
        error: '',
        members: [],
        rosterIds: [],
        board: [],
        cards: [],
        friends: [],
        friendRequests: [],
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
}

// 每个用户（Web 下即每个 ServiceContext/账号）独立的联机会话，互不共享身份与房间
class OnlineSession {
    private readonly cache: OnlineCache = createEmptyCache()
    private client: OnlineClient | null = null

    constructor(private readonly ctx: ServiceContext) { }

    private statusOf(): OnlineStatus {
        return {
            state: this.cache.state,
            serverUrl: this.cache.serverUrl,
            friendCode: this.cache.friendCode,
            deviceId: this.cache.deviceId,
            roomCode: this.cache.roomCode,
            isHost: this.cache.isHost,
            error: this.cache.error
        }
    }

    private snapshotOf(): OnlineSnapshot {
        return { status: this.statusOf(), members: [...this.cache.members], board: [...this.cache.board], cards: [...this.cache.cards] }
    }

    private emitStatus(): void {
        this.ctx.send(EVENT_CHANNELS.onlineStatus, this.statusOf())
    }

    private emitSnapshot(): void {
        this.ctx.send(EVENT_CHANNELS.onlineSnapshot, this.snapshotOf())
    }

    private syncIdentity(): { deviceId: string; friendCode: string } {
        const settings = this.ctx.doc.settings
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
        this.cache.deviceId = deviceId
        this.cache.friendCode = friendCode
        if (changed) {
            void this.ctx.commit((draft) => {
                draft.settings.onlineDeviceId = deviceId
                draft.settings.onlineFriendCode = friendCode
            })
        }
        return { deviceId, friendCode }
    }

    private selfProfile(): { name: string; seal: string | null } {
        const profile = this.ctx.doc.profile
        return { name: profile?.nickname ?? '修行者', seal: profile ? `seed-${profile.avatarSeed}` : null }
    }

    private selfTitles(): { titleM: string; titleF: string } {
        const titles = this.ctx.titles()
        return { titleM: titles.mindfulness.name, titleF: titles.freedom.name }
    }

    private rebuildMembers(): void {
        const byId = new Map(this.cache.board.map((row) => [row.deviceId, row]))

        const ordered: OnlineMember[] = []
        const seen = new Set<string>()
        // 以中继 roster 为准同步成员，避免「仅依赖 peer-state」导致人数为 0
        for (const id of this.cache.rosterIds) {
            if (seen.has(id)) continue
            seen.add(id)
            const row = byId.get(id)
            ordered.push(row ? { ...row } : this.placeholderMember(id))
        }
        // 尚未收到 roster 时，先用已有的 peer-state 兜底
        for (const row of this.cache.board) {
            if (seen.has(row.deviceId)) continue
            seen.add(row.deviceId)
            ordered.push({ ...row })
        }
        // 自己在房间内时始终补进展示列表（本地档案，不向中继上报）
        if (this.cache.roomCode && this.cache.deviceId && !seen.has(this.cache.deviceId)) {
            ordered.unshift(this.placeholderMember(this.cache.deviceId))
        }
        this.cache.members = ordered
    }

    private placeholderMember(deviceId: string): OnlineMember {
        if (deviceId === this.cache.deviceId) {
            const { name, seal } = this.selfProfile()
            const { titleM, titleF } = this.selfTitles()
            return { deviceId, name, seal, titleM, titleF, status: 'online', deltaM: 0, deltaF: 0 }
        }
        return { deviceId, name: '修行者', seal: null, titleM: null, titleF: null, status: 'online', deltaM: 0, deltaF: 0 }
    }

    private sortBoard(): void {
        this.cache.board.sort((a, b) => b.deltaM - a.deltaM || b.deltaF - a.deltaF || a.name.localeCompare(b.name))
    }

    private autoRegister(): void {
        if (!this.client) return
        const { deviceId, friendCode } = this.syncIdentity()
        const { name, seal } = this.selfProfile()
        const payload: Record<string, unknown> = { deviceId, name, friendCode }
        if (seal) payload.seal = seal
        this.client.send('hello', payload)
    }

    private handleMessage(type: string, payload: Record<string, unknown>): void {
        switch (type) {
            case 'welcome':
                this.cache.state = 'connected'
                this.cache.error = ''
                this.emitStatus()
                break
            case 'roster': {
                const members = Array.isArray(payload.members) ? payload.members : []
                const ids = members
                    .map((item) => (item && typeof item === 'object' ? (item as { deviceId?: unknown }).deviceId : null))
                    .filter((id): id is string => typeof id === 'string')
                if (typeof payload.roomCode === 'string') this.cache.roomCode = payload.roomCode
                this.cache.rosterIds = ids
                if (ids.length === 0) {
                    this.cache.board = []
                } else {
                    this.cache.board = this.cache.board.filter((row) => ids.includes(row.deviceId))
                }
                this.rebuildMembers()
                this.emitStatus()
                this.emitSnapshot()
                break
            }
            case 'board': {
                const rows = Array.isArray(payload.rows) ? payload.rows : []
                const sanitized = rows
                    .map((row) => (row && typeof row === 'object' ? sanitizeMember(row as Record<string, unknown>) : null))
                    .filter((row): row is OnlineMember => row !== null)
                this.cache.board = sanitized
                this.sortBoard()
                this.rebuildMembers()
                this.emitSnapshot()
                break
            }
            case 'peer-state': {
                const row = sanitizeMember(payload)
                if (row) {
                    const existing = this.cache.board.find((item) => item.deviceId === row.deviceId)
                    if (existing) Object.assign(existing, row)
                    else this.cache.board.push(row)
                    this.sortBoard()
                    this.rebuildMembers()
                    this.ctx.send(EVENT_CHANNELS.onlinePeerState, row)
                    this.emitSnapshot()
                }
                break
            }
            case 'share-card': {
                const card = sanitizeCard(payload)
                if (card) {
                    this.cache.cards = [card, ...this.cache.cards.filter((item) => item.deviceId !== card.deviceId)].slice(0, 20)
                    this.ctx.send(EVENT_CHANNELS.onlineShare, card)
                    this.emitSnapshot()
                }
                break
            }
            case 'room-dissolved':
                this.cache.roomCode = null
                this.cache.isHost = false
                this.cache.members = []
                this.cache.rosterIds = []
                this.cache.board = []
                this.cache.cards = []
                this.ctx.send(EVENT_CHANNELS.onlineDissolved, payload)
                this.emitStatus()
                this.emitSnapshot()
                break
            case 'friend-list': {
                const list = Array.isArray(payload.friends) ? payload.friends : []
                this.cache.friends = list
                    .map((item) => (item && typeof item === 'object' ? sanitizeFriend(item as Record<string, unknown>) : null))
                    .filter((item): item is OnlineFriend => item !== null)
                this.ctx.send(EVENT_CHANNELS.onlineFriends, { friends: this.cache.friends })
                break
            }
            case 'friend-request-list': {
                const list = Array.isArray(payload.requests) ? payload.requests : []
                this.cache.friendRequests = list
                    .map((item) => (item && typeof item === 'object' ? sanitizeFriendRequest(item as Record<string, unknown>) : null))
                    .filter((item): item is OnlineFriendRequest => item !== null)
                this.ctx.send(EVENT_CHANNELS.onlineFriendRequestsChanged, { requests: this.cache.friendRequests })
                break
            }
            case 'friend-request': {
                const request: OnlineFriendRequestEvent = {
                    fromDeviceId: String(payload.fromDeviceId ?? ''),
                    fromName: typeof payload.fromName === 'string' ? payload.fromName.slice(0, 64) : '道友',
                    fromSeal: typeof payload.fromSeal === 'string' ? payload.fromSeal.slice(0, 32) : null,
                    fromFriendCode: typeof payload.fromFriendCode === 'string' ? payload.fromFriendCode.slice(0, 32) : '',
                    fromTitleM: typeof payload.fromTitleM === 'string' ? payload.fromTitleM.slice(0, 32) : null,
                    fromTitleF: typeof payload.fromTitleF === 'string' ? payload.fromTitleF.slice(0, 32) : null
                }
                if (request.fromDeviceId) this.ctx.send(EVENT_CHANNELS.onlineFriendRequest, request)
                break
            }
            case 'friend-invite':
                this.cache.friendInvite = {
                    fromDeviceId: String(payload.fromDeviceId ?? ''),
                    fromName: String(payload.fromName ?? '道友'),
                    roomCode: String(payload.roomCode ?? '')
                }
                this.ctx.send(EVENT_CHANNELS.onlineFriendInvite, this.cache.friendInvite)
                break
            case 'chat': {
                if (typeof payload.text === 'string') {
                    const message: OnlineChatMessage = {
                        deviceId: String(payload.deviceId ?? ''),
                        name: String(payload.name ?? '道友'),
                        text: payload.text.slice(0, 500),
                        at: Number(payload.at ?? Date.now())
                    }
                    this.cache.chatMessages = [...this.cache.chatMessages, message].slice(-100)
                    this.ctx.send(EVENT_CHANNELS.onlineChat, message)
                }
                break
            }
            case 'announce':
                this.cache.announce = { text: String(payload.text ?? '').slice(0, 200), fromName: String(payload.fromName ?? '房主') }
                this.ctx.send(EVENT_CHANNELS.onlineAnnounce, this.cache.announce)
                break
            case 'kicked':
                this.resetRoomState()
                this.ctx.send(EVENT_CHANNELS.onlineKicked, { roomCode: String(payload.roomCode ?? '') })
                this.emitStatus()
                this.emitSnapshot()
                break
            case 'host-changed':
                this.cache.hostDeviceId = String(payload.hostDeviceId ?? '')
                this.ctx.send(EVENT_CHANNELS.onlineHostChanged, { hostDeviceId: this.cache.hostDeviceId })
                break
            case 'focus-state':
                this.cache.focus = {
                    active: Boolean(payload.active),
                    startedAt: Number(payload.startedAt ?? 0),
                    plannedSeconds: Number(payload.plannedSeconds ?? 0),
                    byName: String(payload.byName ?? '')
                }
                this.ctx.send(EVENT_CHANNELS.onlineFocusState, this.cache.focus)
                break
            case 'team-progress':
                this.cache.team = { totalMinutes: Number(payload.totalMinutes ?? 0), targetMinutes: Number(payload.targetMinutes ?? 0) }
                this.ctx.send(EVENT_CHANNELS.onlineTeamProgress, this.cache.team)
                break
            case 'cheer':
                this.ctx.send(EVENT_CHANNELS.onlineCheer, {
                    fromDeviceId: String(payload.fromDeviceId ?? ''),
                    fromName: String(payload.fromName ?? '道友'),
                    toDeviceId: String(payload.toDeviceId ?? ''),
                    kind: payload.kind === 'flower' ? 'flower' : 'like',
                    combo: Number(payload.combo ?? 0)
                })
                break
            case 'cheer-board': {
                const rows = Array.isArray(payload.rows) ? payload.rows : []
                this.cache.cheers = rows.map((item) => {
                    const row = item as Record<string, unknown>
                    return {
                        deviceId: String(row.deviceId ?? ''),
                        name: String(row.name ?? '修行者'),
                        likes: Number(row.likes ?? 0),
                        flowers: Number(row.flowers ?? 0),
                        combo: Number(row.combo ?? 0)
                    }
                })
                this.ctx.send(EVENT_CHANNELS.onlineCheerBoard, { rows: this.cache.cheers })
                break
            }
            case 'verdict-board': {
                const cards = Array.isArray(payload.cards) ? payload.cards : []
                this.cache.verdicts = cards.map((item) => {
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
                this.ctx.send(EVENT_CHANNELS.onlineVerdictBoard, { cards: this.cache.verdicts })
                break
            }
            case 'verdict-consensus':
                this.cache.consensus = { cardId: String(payload.cardId ?? ''), verdictText: String(payload.verdictText ?? ''), byName: String(payload.byName ?? '房主') }
                this.ctx.send(EVENT_CHANNELS.onlineVerdictConsensus, this.cache.consensus)
                break
            case 'room-report': {
                const membersRaw = Array.isArray(payload.members) ? payload.members : []
                const cheerTop = payload.cheerTop && typeof payload.cheerTop === 'object' ? (payload.cheerTop as Record<string, unknown>) : null
                this.cache.report = {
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
                this.ctx.send(EVENT_CHANNELS.onlineRoomReport, this.cache.report)
                break
            }
            case 'error':
                this.cache.error = String(payload.message ?? payload.code ?? '联机错误')
                this.ctx.send(EVENT_CHANNELS.onlineError, { code: String(payload.code ?? ''), message: this.cache.error })
                this.emitStatus()
                break
            default:
                break
        }
    }

    private resetRoomState(): void {
        this.cache.roomCode = null
        this.cache.isHost = false
        this.cache.members = []
        this.cache.rosterIds = []
        this.cache.board = []
        this.cache.cards = []
        this.cache.chatMessages = []
        this.cache.announce = null
        this.cache.hostDeviceId = null
        this.cache.focus = null
        this.cache.team = null
        this.cache.cheers = []
        this.cache.verdicts = []
        this.cache.consensus = null
        this.cache.report = null
    }

    getStatus(): Result<OnlineStatus> {
        if (!this.cache.serverUrl) this.cache.serverUrl = this.ctx.doc.settings.onlineServerUrl ?? ''
        if (!this.cache.deviceId) this.syncIdentity()
        return ok(this.statusOf())
    }

    getSnapshot(): Result<OnlineSnapshot> {
        this.getStatus()
        return ok(this.snapshotOf())
    }

    connectOnline(input: OnlineConnectInput): Result<OnlineStatus> {
        const serverUrl = (input.serverUrl ?? '').trim()
        if (!serverUrl) return fail('E_VALIDATION', '服务器地址不能为空')
        this.syncIdentity()
        this.cache.serverUrl = serverUrl
        this.cache.state = 'connecting'
        this.cache.error = ''
        void this.ctx.commit((draft) => {
            draft.settings.onlineEnabled = true
            draft.settings.onlineServerUrl = serverUrl
        })
        if (this.client) this.client.disconnect()
        this.client = new OnlineClient({
            onState: (state, detail) => {
                this.cache.state = state
                if (detail) this.cache.error = detail
                if (state === 'offline' && !detail) this.cache.error = ''
                this.emitStatus()
                if (state === 'connected') this.autoRegister()
            },
            onMessage: (type, payload) => this.handleMessage(type, payload)
        })
        this.client.connect(serverUrl)
        this.emitStatus()
        return ok(this.statusOf())
    }

    disconnectOnline(): Result<OnlineStatus> {
        if (this.client) {
            if (this.cache.roomCode && this.client.isOpen()) this.client.send('room-leave', {})
            this.client.disconnect()
        }
        this.client = null
        this.cache.state = 'offline'
        this.resetRoomState()
        this.cache.friendRequests = []
        this.cache.error = ''
        void this.ctx.commit((draft) => {
            draft.settings.onlineEnabled = false
        })
        this.emitStatus()
        this.emitSnapshot()
        return ok(this.statusOf())
    }

    registerOnline(input: OnlineRegisterInput): Result<OnlineStatus> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        const { deviceId } = this.syncIdentity()
        if (input.friendCode) this.cache.friendCode = input.friendCode
        if (input.friendCode) {
            void this.ctx.commit((draft) => {
                draft.settings.onlineFriendCode = input.friendCode
            })
        }
        const payload: Record<string, unknown> = { deviceId, name: input.name, friendCode: input.friendCode }
        if (input.seal) payload.seal = input.seal
        this.client.send('hello', payload)
        return ok(this.statusOf())
    }

    roomCreate(input: OnlineRoomCreateInput): Result<OnlineStatus> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        const payload: Record<string, unknown> = {}
        if (input.passphrase) payload.passphrase = input.passphrase
        this.client.send('room-create', payload)
        this.cache.isHost = true
        return ok(this.statusOf())
    }

    roomJoin(input: OnlineRoomJoinInput): Result<OnlineStatus> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        const roomCode = (input.roomCode ?? '').trim().toUpperCase()
        if (!roomCode) return fail('E_VALIDATION', '房间码不能为空')
        const payload: Record<string, unknown> = { roomCode }
        if (input.passphrase) payload.passphrase = input.passphrase
        this.client.send('room-join', payload)
        this.cache.isHost = false
        return ok(this.statusOf())
    }

    roomLeave(): Result<OnlineStatus> {
        if (this.client) this.client.send('room-leave', {})
        this.resetRoomState()
        this.emitStatus()
        this.emitSnapshot()
        return ok(this.statusOf())
    }

    roomDissolve(): Result<OnlineStatus> {
        if (this.client) this.client.send('room-leave', { dissolve: true })
        this.resetRoomState()
        this.emitStatus()
        this.emitSnapshot()
        return ok(this.statusOf())
    }

    sendState(input: OnlineStateInput): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        const { deviceId } = this.syncIdentity()
        const { name, seal } = this.selfProfile()
        const { titleM, titleF } = this.selfTitles()
        const net = this.ctx.dayNet(this.ctx.today())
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
        this.client.send('peer-state', payload)
        return ok(undefined)
    }

    shareCard(input: OnlineShareInput): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        const { name, seal } = this.selfProfile()
        const { titleM, titleF } = this.selfTitles()
        const verdictText = (input.verdictText ?? '').trim()
        if (!verdictText) return fail('E_VALIDATION', '判词内容为空')
        const payload: Record<string, unknown> = { name, titleM, titleF, verdictText }
        if (seal) payload.seal = seal
        this.client.send('share-card', payload)
        return ok(undefined)
    }

    getFriends(): Result<OnlineFriendList> {
        return ok({ friends: [...this.cache.friends] })
    }

    friendList(): Result<OnlineFriendList> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        this.client.send('friend-list', {})
        return ok({ friends: [...this.cache.friends] })
    }

    friendAdd(input: OnlineFriendAddInput): Result<OnlineFriendList> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        const friendCode = (input.friendCode ?? '').trim().toUpperCase()
        if (!friendCode) return fail('E_VALIDATION', '修行号不能为空')
        this.client.send('friend-add', { friendCode })
        this.client.send('friend-request-list', {})
        // 说明：返回的 friends 仅为「请求已发送」时的快照，不代表最新好友列表
        return ok({ friends: [...this.cache.friends] })
    }

    friendRequests(): Result<OnlineFriendRequestList> {
        if (!this.client || !this.client.isOpen()) return ok({ requests: [] })
        this.client.send('friend-request-list', {})
        return ok({ requests: [...this.cache.friendRequests] })
    }

    friendAccept(input: OnlineFriendActionInput): Result<OnlineFriendRequestList> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        const fromDeviceId = (input.fromDeviceId ?? '').trim()
        if (!fromDeviceId) return fail('E_VALIDATION', '申请标识不能为空')
        this.client.send('friend-request-accept', { fromDeviceId })
        return ok({ requests: [...this.cache.friendRequests] })
    }

    friendReject(input: OnlineFriendActionInput): Result<OnlineFriendRequestList> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        const fromDeviceId = (input.fromDeviceId ?? '').trim()
        if (!fromDeviceId) return fail('E_VALIDATION', '申请标识不能为空')
        this.client.send('friend-request-reject', { fromDeviceId })
        return ok({ requests: [...this.cache.friendRequests] })
    }

    friendRemove(input: OnlineFriendRemoveInput): Result<OnlineFriendList> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        this.client.send('friend-remove', { deviceId: input.deviceId })
        return ok({ friends: [...this.cache.friends] })
    }

    friendInvite(input: OnlineFriendInviteInput): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        const roomCode = input.roomCode ?? this.cache.roomCode ?? ''
        if (!roomCode) return fail('E_CONFLICT', '尚未进入房间，无法邀请')
        this.client.send('friend-invite', { toDeviceId: input.toDeviceId, roomCode })
        return ok(undefined)
    }

    chat(input: OnlineChatInput): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        const text = (input.text ?? '').trim()
        if (!text) return fail('E_VALIDATION', '消息不能为空')
        this.client.send('chat', { text })
        return ok(undefined)
    }

    announce(input: OnlineAnnounceInput): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        this.client.send('announce', { text: (input.text ?? '').slice(0, 200) })
        return ok(undefined)
    }

    kick(input: OnlineKickInput): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        this.client.send('kick', { deviceId: input.deviceId })
        return ok(undefined)
    }

    transferHost(input: OnlineTransferHostInput): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        this.client.send('transfer-host', { deviceId: input.deviceId })
        return ok(undefined)
    }

    startFocus(input: OnlineFocusStartInput): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        this.client.send('focus-start', { plannedMinutes: input.plannedMinutes })
        return ok(undefined)
    }

    stopFocus(): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        this.client.send('focus-stop', {})
        return ok(undefined)
    }

    setTeamGoal(input: OnlineTeamGoalInput): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        this.client.send('team-goal', { targetMinutes: input.targetMinutes })
        return ok(undefined)
    }

    cheer(input: OnlineCheerInput): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        this.client.send('cheer', { toDeviceId: input.toDeviceId, kind: input.kind })
        return ok(undefined)
    }

    verdictLike(input: OnlineVerdictLikeInput): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        this.client.send('verdict-like', { cardId: input.cardId })
        return ok(undefined)
    }

    verdictConsensus(input: OnlineVerdictConsensusInput): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        this.client.send('verdict-consensus', { cardId: input.cardId })
        return ok(undefined)
    }

    requestRoomReport(): Result<void> {
        if (!this.client || !this.client.isOpen()) return fail('E_CONFLICT', '尚未连接到服务器')
        this.client.send('room-report-request', {})
        return ok(undefined)
    }

    shutdown(): void {
        if (this.client) this.client.disconnect()
        this.client = null
        this.cache.state = 'offline'
        this.resetRoomState()
        this.cache.friendRequests = []
    }
}

// 以 ServiceContext 为键隔离会话：桌面端只有一个 ctx，Web 端每个账号各自一个 ctx
const sessions = new WeakMap<ServiceContext, OnlineSession>()

function sessionOf(ctx: ServiceContext): OnlineSession {
    let session = sessions.get(ctx)
    if (!session) {
        session = new OnlineSession(ctx)
        sessions.set(ctx, session)
    }
    return session
}

export function getStatus(ctx: ServiceContext): Result<OnlineStatus> {
    return sessionOf(ctx).getStatus()
}

export function getSnapshot(ctx: ServiceContext): Result<OnlineSnapshot> {
    return sessionOf(ctx).getSnapshot()
}

export function connectOnline(ctx: ServiceContext, input: OnlineConnectInput): Result<OnlineStatus> {
    return sessionOf(ctx).connectOnline(input)
}

export function disconnectOnline(ctx: ServiceContext): Result<OnlineStatus> {
    return sessionOf(ctx).disconnectOnline()
}

export function registerOnline(ctx: ServiceContext, input: OnlineRegisterInput): Result<OnlineStatus> {
    return sessionOf(ctx).registerOnline(input)
}

export function roomCreate(ctx: ServiceContext, input: OnlineRoomCreateInput): Result<OnlineStatus> {
    return sessionOf(ctx).roomCreate(input)
}

export function roomJoin(ctx: ServiceContext, input: OnlineRoomJoinInput): Result<OnlineStatus> {
    return sessionOf(ctx).roomJoin(input)
}

export function roomLeave(ctx: ServiceContext): Result<OnlineStatus> {
    return sessionOf(ctx).roomLeave()
}

export function roomDissolve(ctx: ServiceContext): Result<OnlineStatus> {
    return sessionOf(ctx).roomDissolve()
}

export function sendState(ctx: ServiceContext, input: OnlineStateInput): Result<void> {
    return sessionOf(ctx).sendState(input)
}

export function shareCard(ctx: ServiceContext, input: OnlineShareInput): Result<void> {
    return sessionOf(ctx).shareCard(input)
}

export function getFriends(ctx: ServiceContext): Result<OnlineFriendList> {
    return sessionOf(ctx).getFriends()
}

export function friendList(ctx: ServiceContext): Result<OnlineFriendList> {
    return sessionOf(ctx).friendList()
}

export function friendAdd(ctx: ServiceContext, input: OnlineFriendAddInput): Result<OnlineFriendList> {
    return sessionOf(ctx).friendAdd(input)
}

export function friendRequests(ctx: ServiceContext): Result<OnlineFriendRequestList> {
    return sessionOf(ctx).friendRequests()
}

export function friendAccept(ctx: ServiceContext, input: OnlineFriendActionInput): Result<OnlineFriendRequestList> {
    return sessionOf(ctx).friendAccept(input)
}

export function friendReject(ctx: ServiceContext, input: OnlineFriendActionInput): Result<OnlineFriendRequestList> {
    return sessionOf(ctx).friendReject(input)
}

export function friendRemove(ctx: ServiceContext, input: OnlineFriendRemoveInput): Result<OnlineFriendList> {
    return sessionOf(ctx).friendRemove(input)
}

export function friendInvite(ctx: ServiceContext, input: OnlineFriendInviteInput): Result<void> {
    return sessionOf(ctx).friendInvite(input)
}

export function chat(ctx: ServiceContext, input: OnlineChatInput): Result<void> {
    return sessionOf(ctx).chat(input)
}

export function announce(ctx: ServiceContext, input: OnlineAnnounceInput): Result<void> {
    return sessionOf(ctx).announce(input)
}

export function kick(ctx: ServiceContext, input: OnlineKickInput): Result<void> {
    return sessionOf(ctx).kick(input)
}

export function transferHost(ctx: ServiceContext, input: OnlineTransferHostInput): Result<void> {
    return sessionOf(ctx).transferHost(input)
}

export function startFocus(ctx: ServiceContext, input: OnlineFocusStartInput): Result<void> {
    return sessionOf(ctx).startFocus(input)
}

export function stopFocus(ctx: ServiceContext): Result<void> {
    return sessionOf(ctx).stopFocus()
}

export function setTeamGoal(ctx: ServiceContext, input: OnlineTeamGoalInput): Result<void> {
    return sessionOf(ctx).setTeamGoal(input)
}

export function cheer(ctx: ServiceContext, input: OnlineCheerInput): Result<void> {
    return sessionOf(ctx).cheer(input)
}

export function verdictLike(ctx: ServiceContext, input: OnlineVerdictLikeInput): Result<void> {
    return sessionOf(ctx).verdictLike(input)
}

export function verdictConsensus(ctx: ServiceContext, input: OnlineVerdictConsensusInput): Result<void> {
    return sessionOf(ctx).verdictConsensus(input)
}

export function requestRoomReport(ctx: ServiceContext): Result<void> {
    return sessionOf(ctx).requestRoomReport()
}

// 进程退出：各用户会话随进程结束，无需跨账号全局清理
export function shutdownOnline(): void {
    /* 会话以 WeakMap 隔离持有，进程退出时无需逐个清理 */
}