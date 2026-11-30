export type OnlineConnectionState = 'offline' | 'connecting' | 'connected' | 'reconnecting'

export type OnlinePeerStatus = 'online' | 'focus' | 'rest' | 'away' | 'offline'

export interface OnlineMember {
    deviceId: string
    name: string
    seal: string | null
    titleM: string | null
    titleF: string | null
    status: OnlinePeerStatus
    deltaM: number
    deltaF: number
}

export interface OnlineBoardRow {
    deviceId: string
    name: string
    seal: string | null
    titleM: string | null
    titleF: string | null
    status: OnlinePeerStatus
    deltaM: number
    deltaF: number
}

export interface OnlineShareCard {
    deviceId: string
    name: string
    seal: string | null
    titleM: string | null
    titleF: string | null
    verdictText: string
    createdAt: number
}

export interface OnlineStatus {
    state: OnlineConnectionState
    serverUrl: string
    friendCode: string
    deviceId: string
    roomCode: string | null
    isHost: boolean
    error: string
}

export interface OnlineSnapshot {
    status: OnlineStatus
    members: OnlineMember[]
    board: OnlineBoardRow[]
    cards: OnlineShareCard[]
}

export interface OnlineConnectInput {
    serverUrl: string
}

export interface OnlineRegisterInput {
    name: string
    seal?: string | null
    friendCode: string
}

export interface OnlineRoomCreateInput {
    passphrase?: string
}

export interface OnlineRoomJoinInput {
    roomCode: string
    passphrase?: string
}

export interface OnlineStateInput {
    status: 'online' | 'focus' | 'rest' | 'away'
    titleM: string | null
    titleF: string | null
    deltaM: number
    deltaF: number
    invisible?: boolean
}

export interface OnlineShareInput {
    verdictText: string
}
export interface OnlineFriend {
    deviceId: string
    name: string
    seal: string | null
    titleM: string | null
    titleF: string | null
    status: OnlinePeerStatus
    online: boolean
    friendCode: string
}

export interface OnlineFriendList {
    friends: OnlineFriend[]
}

// 好友申请（来自 friend-request-list，字段与中继列表项一致）
export interface OnlineFriendRequest {
    fromDeviceId: string
    name: string
    seal: string | null
    titleM: string | null
    titleF: string | null
    friendCode: string
    createdAt: number
    updatedAt: number
}

export interface OnlineFriendRequestList {
    requests: OnlineFriendRequest[]
}

export interface OnlineFriendRequestInput {
    friendCode: string
}

export interface OnlineFriendActionInput {
    fromDeviceId: string
}

// friend-request 事件 payload（中继推送字段前缀为 from）
export interface OnlineFriendRequestEvent {
    fromDeviceId: string
    fromName: string
    fromSeal: string | null
    fromFriendCode: string
    fromTitleM: string | null
    fromTitleF: string | null
}

export interface OnlineFriendAddInput {
    friendCode: string
}

export interface OnlineFriendRemoveInput {
    deviceId: string
}

export interface OnlineFriendInviteInput {
    toDeviceId: string
    roomCode?: string
}

export interface OnlineFriendInvite {
    fromDeviceId: string
    fromName: string
    roomCode: string
}
export interface OnlineChatMessage {
    deviceId: string
    name: string
    text: string
    at: number
}

export interface OnlineAnnounce {
    text: string
    fromName: string
}

export interface OnlineHostChanged {
    hostDeviceId: string
}

export interface OnlineChatInput {
    text: string
}

export interface OnlineAnnounceInput {
    text: string
}

export interface OnlineKickInput {
    deviceId: string
}

export interface OnlineTransferHostInput {
    deviceId: string
}
export interface OnlineFocusState {
    active: boolean
    startedAt: number
    plannedSeconds: number
    byName: string
}

export interface OnlineTeamProgress {
    totalMinutes: number
    targetMinutes: number
}

export interface OnlineFocusStartInput {
    plannedMinutes: number
}

export interface OnlineTeamGoalInput {
    targetMinutes: number
}
export interface OnlineCheerInput {
    toDeviceId: string
    kind: 'like' | 'flower'
}

export interface OnlineCheerEvent {
    fromDeviceId: string
    fromName: string
    toDeviceId: string
    kind: 'like' | 'flower'
    combo: number
}

export interface OnlineCheerRow {
    deviceId: string
    name: string
    likes: number
    flowers: number
    combo: number
}

export interface OnlineCheerBoard {
    rows: OnlineCheerRow[]
}
export interface OnlineVerdictCard {
    cardId: string
    deviceId: string
    name: string
    titleM: string | null
    titleF: string | null
    verdictText: string
    createdAt: number
    likes: number
}

export interface OnlineVerdictBoard {
    cards: OnlineVerdictCard[]
}

export interface OnlineVerdictConsensus {
    cardId: string
    verdictText: string
    byName: string
}

export interface OnlineVerdictLikeInput {
    cardId: string
}

export interface OnlineVerdictConsensusInput {
    cardId: string
}
export interface OnlineReportMember {
    deviceId: string
    name: string
    titleM: string | null
    titleF: string | null
    deltaM: number
    deltaF: number
    status: string
}

export interface OnlineRoomReport {
    members: OnlineReportMember[]
    totalM: number
    totalF: number
    teamMinutes: number
    teamTarget: number
    cheerTop: { name: string; total: number } | null
    verdictCount: number
}