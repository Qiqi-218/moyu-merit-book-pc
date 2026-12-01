import { defineStore } from 'pinia'
import type {
    OnlineAnnounce,
    OnlineChatMessage,
    OnlineCheerRow,
    OnlineVerdictCard,
    OnlineVerdictConsensus,
    OnlineRoomReport,
    OnlineConnectInput,
    OnlineFocusState,
    OnlineFriend,
    OnlineFriendInvite,
    OnlineFriendList,
    OnlineFriendRequest,
    OnlineRoomJoinInput,
    OnlineSnapshot,
    OnlineStatus,
    OnlineTeamProgress
} from '@shared/types/online'

export const useOnlineStore = defineStore('online', {
    state: () => ({
        status: null as OnlineStatus | null,
        snapshot: null as OnlineSnapshot | null,
        friends: [] as OnlineFriend[],
        friendRequests: [] as OnlineFriendRequest[],
        friendInvite: null as OnlineFriendInvite | null,
        chatMessages: [] as OnlineChatMessage[],
        announce: null as OnlineAnnounce | null,
        hostDeviceId: null as string | null,
        focus: null as OnlineFocusState | null,
        team: null as OnlineTeamProgress | null,
        cheers: [] as OnlineCheerRow[],
        verdicts: [] as OnlineVerdictCard[],
        consensus: null as OnlineVerdictConsensus | null,
        favorites: [] as OnlineVerdictCard[],
        report: null as OnlineRoomReport | null
    }),
    getters: {
        state: (store) => store.status?.state ?? 'offline',
        connected: (store) => store.status?.state === 'connected',
        inRoom: (store) => Boolean(store.status?.roomCode),
        roomCode: (store) => store.status?.roomCode ?? '',
        isHost: (store) => Boolean(store.status?.isHost),
        members: (store) => store.snapshot?.members ?? [],
        board: (store) => store.snapshot?.board ?? [],
        cards: (store) => store.snapshot?.cards ?? []
    },
    actions: {
        hydrateStatus(status: OnlineStatus): void {
            this.status = status
        },
        hydrateSnapshot(snapshot: OnlineSnapshot): void {
            if (!snapshot) return
            this.snapshot = snapshot
            this.status = snapshot.status
        },
        hydrateFriends(list: OnlineFriendList): void {
            if (!list || !Array.isArray(list.friends)) return
            this.friends = list.friends
        },
        hydrateFriendRequests(list: OnlineFriendRequest[]): void {
            if (!Array.isArray(list)) return
            this.friendRequests = list
        },
        setInvite(invite: OnlineFriendInvite | null): void {
            this.friendInvite = invite
        },
        hydrateChat(message: OnlineChatMessage): void {
            if (!message) return
            this.chatMessages = [...this.chatMessages, message].slice(-100)
        },
        hydrateAnnounce(announce: OnlineAnnounce): void {
            this.announce = announce
        },
        setHost(hostDeviceId: string): void {
            this.hostDeviceId = hostDeviceId
        },
        hydrateFocus(focus: OnlineFocusState): void {
            this.focus = focus
        },
        hydrateTeam(team: OnlineTeamProgress): void {
            this.team = team
        },
        hydrateCheers(rows: OnlineCheerRow[]): void {
            this.cheers = rows
        },
        hydrateVerdicts(cards: OnlineVerdictCard[]): void {
            this.verdicts = cards
        },
        hydrateConsensus(consensus: OnlineVerdictConsensus | null): void {
            this.consensus = consensus
        },
        hydrateReport(report: OnlineRoomReport | null): void {
            this.report = report
        },
        loadFavorites(): void {
            try {
                const raw = localStorage.getItem('moyu-online-favorites')
                this.favorites = raw ? (JSON.parse(raw) as OnlineVerdictCard[]) : []
            } catch {
                this.favorites = []
            }
        },
        toggleFavorite(card: OnlineVerdictCard): boolean {
            const exists = this.favorites.some((item) => item.cardId === card.cardId)
            this.favorites = exists ? this.favorites.filter((item) => item.cardId !== card.cardId) : [...this.favorites, card]
            try {
                localStorage.setItem('moyu-online-favorites', JSON.stringify(this.favorites))
            } catch {
                /* ignore */
            }
            return !exists
        },
        async refresh(): Promise<void> {
            const [statusResult, snapshotResult] = await Promise.all([window.moyu.online.status(), window.moyu.online.snapshot()])
            if (statusResult.ok && !this.status) this.status = statusResult.data
            if (snapshotResult.ok) this.hydrateSnapshot(snapshotResult.data)
            if (this.connected) await this.loadFriendRequests()
        },
        async connect(input: OnlineConnectInput): Promise<string | null> {
            const result = await window.moyu.online.connect(input)
            if (!result.ok) return result.error.message
            this.status = result.data
            return null
        },
        async disconnect(): Promise<void> {
            const result = await window.moyu.online.disconnect()
            if (result.ok) this.status = result.data
            this.snapshot = null
            this.friends = []
            this.friendRequests = []
            this.friendInvite = null
            this.chatMessages = []
            this.announce = null
            this.hostDeviceId = null
            this.focus = null
            this.team = null
        },
        async createRoom(passphrase?: string): Promise<string | null> {
            const result = await window.moyu.online.roomCreate({ passphrase })
            if (!result.ok) return result.error.message
            this.status = result.data
            return null
        },
        async joinRoom(input: OnlineRoomJoinInput): Promise<string | null> {
            const result = await window.moyu.online.roomJoin(input)
            if (!result.ok) return result.error.message
            this.status = result.data
            return null
        },
        async leaveRoom(): Promise<void> {
            const result = await window.moyu.online.roomLeave()
            if (result.ok) this.status = result.data
            this.chatMessages = []
            this.announce = null
            this.focus = null
            this.team = null
        },
        async dissolveRoom(): Promise<void> {
            const result = await window.moyu.online.roomDissolve()
            if (result.ok) this.status = result.data
            this.chatMessages = []
            this.announce = null
            this.focus = null
            this.team = null
        },
        async shareCard(verdictText: string): Promise<string | null> {
            const result = await window.moyu.online.shareCard({ verdictText })
            return result.ok ? null : result.error.message
        },
        async loadFriends(): Promise<void> {
            if (!this.connected) return
            const result = await window.moyu.online.friendList()
            if (result.ok) this.friends = result.data.friends
        },
        async loadFriendRequests(): Promise<void> {
            if (!this.connected) return
            const result = await window.moyu.online.friendRequests()
            if (result.ok) this.hydrateFriendRequests(result.data.requests)
        },
        async addFriend(friendCode: string): Promise<string | null> {
            const result = await window.moyu.online.friendAdd({ friendCode })
            if (!result.ok) return result.error.message
            // 不再用返回值覆盖本地好友列表（该返回值仅为请求已发送的快照）
            await this.loadFriendRequests()
            // 兜底：抵消 friendRequests() 同步返回旧缓存的时序，300ms 后再拉一次
            window.setTimeout(() => void this.loadFriendRequests(), 300)
            return null
        },
        async acceptFriend(fromDeviceId: string): Promise<string | null> {
            const result = await window.moyu.online.friendAccept({ fromDeviceId })
            if (!result.ok) return result.error.message
            this.hydrateFriendRequests(result.data.requests)
            return null
        },
        async rejectFriend(fromDeviceId: string): Promise<string | null> {
            const result = await window.moyu.online.friendReject({ fromDeviceId })
            if (!result.ok) return result.error.message
            this.hydrateFriendRequests(result.data.requests)
            return null
        },
        async removeFriend(deviceId: string): Promise<string | null> {
            const result = await window.moyu.online.friendRemove({ deviceId })
            if (!result.ok) return result.error.message
            this.friends = result.data.friends
            return null
        },
        async inviteFriend(toDeviceId: string): Promise<string | null> {
            const result = await window.moyu.online.friendInvite({ toDeviceId })
            return result.ok ? null : result.error.message
        },
        async sendChat(text: string): Promise<string | null> {
            const result = await window.moyu.online.chat({ text })
            return result.ok ? null : result.error.message
        },
        async setAnnounce(text: string): Promise<string | null> {
            const result = await window.moyu.online.announce({ text })
            return result.ok ? null : result.error.message
        },
        async kick(deviceId: string): Promise<string | null> {
            const result = await window.moyu.online.kick({ deviceId })
            return result.ok ? null : result.error.message
        },
        async transferHost(deviceId: string): Promise<string | null> {
            const result = await window.moyu.online.transferHost({ deviceId })
            return result.ok ? null : result.error.message
        },
        async startFocus(plannedMinutes: number): Promise<string | null> {
            const result = await window.moyu.online.startFocus({ plannedMinutes })
            return result.ok ? null : result.error.message
        },
        async stopFocus(): Promise<string | null> {
            const result = await window.moyu.online.stopFocus()
            return result.ok ? null : result.error.message
        },
        async setTeamGoal(targetMinutes: number): Promise<string | null> {
            const result = await window.moyu.online.setTeamGoal({ targetMinutes })
            return result.ok ? null : result.error.message
        },
        async cheer(toDeviceId: string, kind: 'like' | 'flower'): Promise<string | null> {
            const result = await window.moyu.online.cheer({ toDeviceId, kind })
            return result.ok ? null : result.error.message
        },
        async verdictLike(cardId: string): Promise<string | null> {
            const result = await window.moyu.online.verdictLike({ cardId })
            return result.ok ? null : result.error.message
        },
        async verdictConsensus(cardId: string): Promise<string | null> {
            const result = await window.moyu.online.verdictConsensus({ cardId })
            return result.ok ? null : result.error.message
        },
        async requestRoomReport(): Promise<string | null> {
            const result = await window.moyu.online.requestRoomReport()
            return result.ok ? null : result.error.message
        },
        async sendState(input: { status: 'online' | 'focus' | 'rest' | 'away'; deltaM: number; deltaF: number; titleM?: string | null; titleF?: string | null }): Promise<string | null> {
            const result = await window.moyu.online.sendState({
                status: input.status,
                deltaM: input.deltaM,
                deltaF: input.deltaF,
                titleM: input.titleM ?? null,
                titleF: input.titleF ?? null
            })
            return result.ok ? null : result.error.message
        }
    }
})