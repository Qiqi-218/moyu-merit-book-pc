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
}

export interface OnlineFriendList {
    friends: OnlineFriend[]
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