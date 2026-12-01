<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import SectionCard from '@/components/common/SectionCard.vue'
import AppButton from '@/components/common/AppButton.vue'
import TextInput from '@/components/common/TextInput.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import RoomInteraction from '@/components/online/RoomInteraction.vue'
import { useOnlineStore } from '@/stores/online'
import { useAppStore } from '@/stores/app'
import { useUiStore } from '@/stores/ui'
import { onlineErrorText } from '@/utils/onlineErrorText'
import { formatDateCN } from '@shared/dateUtils'
import type { OnlineFriend, OnlineFriendRequest } from '@shared/types/online'

const online = useOnlineStore()
const app = useAppStore()
const ui = useUiStore()

const serverUrl = ref('')
const friendCodeInput = ref('')
const joinCode = ref('')
const joinPassphrase = ref('')
const roomPassphrase = ref('')
const busy = ref('')
const invitedIds = ref<string[]>([])
const highlightInvite = ref(false)
const dissolveOpen = ref(false)
const friendListRef = ref<HTMLElement | null>(null)

const connected = computed(() => online.connected)

// 兜底轮询：SSE 未能及时更新时，每 3 秒补拉好友与申请（异常静默）
let pollTimer: number | null = null
function startFriendPolling(): void {
    if (pollTimer !== null) return
    pollTimer = window.setInterval(() => {
        if (!online.connected) return
        void online.loadFriendRequests()
        void online.loadFriends()
    }, 3000)
}
function stopFriendPolling(): void {
    if (pollTimer !== null) {
        window.clearInterval(pollTimer)
        pollTimer = null
    }
}
watch(connected, (value) => {
    if (value) startFriendPolling()
    else stopFriendPolling()
})

onUnmounted(() => {
    stopFriendPolling()
})
const inRoom = computed(() => online.inRoom)
const isHost = computed(() => online.isHost)
const members = computed(() => online.members)
const requests = computed(() => online.friendRequests)
const friends = computed(() => online.friends)
const friendInvite = computed(() => online.friendInvite)
const myCode = computed(() => online.status?.friendCode || app.settings?.onlineFriendCode || '——')

const stateLabel = computed(() => {
    const map: Record<string, string> = { offline: '未连接', connecting: '连接中', connected: '已连接', reconnecting: '重连中' }
    return map[online.state] ?? online.state
})

function normalizeCode(raw: string, max: number): string {
    return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, max)
}

function onFriendCodeInput(value: string): void {
    friendCodeInput.value = normalizeCode(value, 6)
}

function onJoinCodeInput(value: string): void {
    joinCode.value = normalizeCode(value, 8)
}

function relativeTime(timestamp: number): string {
    const diff = Date.now() - timestamp
    if (!Number.isFinite(diff) || diff < 0) return '刚刚'
    const minutes = Math.floor(diff / 60000)
    if (minutes < 1) return '刚刚'
    if (minutes < 60) return `${minutes} 分钟前`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours} 小时前`
    const days = Math.floor(hours / 24)
    if (days < 30) return `${days} 天前`
    return formatDateCN(new Date(timestamp).toISOString().slice(0, 10))
}

async function copyText(text: string, label: string): Promise<void> {
    if (!text) return
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text)
            ui.pushToast(`${label}已复制`, text, 'success')
            return
        }
        throw new Error('clipboard-unavailable')
    } catch {
        ui.pushToast(`${label}没有复制成功`, `请手动复制：${text}`)
    }
}

function copyCode(): void {
    if (myCode.value === '——') {
        ui.pushToast('修行号还没准备好', '连接中继后会显示')
        return
    }
    void copyText(myCode.value, '修行号')
}

function copyRoomCode(): void {
    if (!online.roomCode) return
    void copyText(online.roomCode, '房间码')
}

async function connectRelay(): Promise<void> {
    const target = (serverUrl.value || String(app.settings?.onlineServerUrl ?? '')).trim()
    if (!target) {
        ui.pushToast('还没有配置中继地址', '可到「修行设置」里填写后再连接')
        return
    }
    busy.value = 'connect'
    const error = await online.connect({ serverUrl: target })
    busy.value = ''
    if (error) ui.pushToast(onlineErrorText('', error))
    else ui.pushToast('正在连接中继', '连上后会显示道友与房间')
}

async function disconnectRelay(): Promise<void> {
    await online.disconnect()
    ui.pushToast('已断开联机')
}

async function sendFriendRequest(): Promise<void> {
    const code = friendCodeInput.value
    if (code.length < 6) {
        ui.pushToast('修行号还不足 6 位', '请核对后再发送')
        return
    }
    busy.value = 'friend-add'
    const error = await online.addFriend(code)
    busy.value = ''
    if (error) ui.pushToast(onlineErrorText('', error))
    else {
        ui.pushToast('申请已送达', '等待对方处理', 'success')
        friendCodeInput.value = ''
    }
}

async function acceptRequest(request: OnlineFriendRequest): Promise<void> {
    busy.value = `accept-${request.fromDeviceId}`
    const error = await online.acceptFriend(request.fromDeviceId)
    busy.value = ''
    if (error) ui.pushToast(onlineErrorText('', error))
    else {
        ui.pushToast('已接受道友申请', request.name || '修行者', 'success')
        await online.loadFriends()
    }
}

async function rejectRequest(request: OnlineFriendRequest): Promise<void> {
    busy.value = `reject-${request.fromDeviceId}`
    const error = await online.rejectFriend(request.fromDeviceId)
    busy.value = ''
    if (error) ui.pushToast(onlineErrorText('', error))
    else ui.pushToast('已婉拒这次申请')
}

async function inviteFriend(friend: OnlineFriend): Promise<void> {
    if (!friend.online) {
        ui.pushToast('当前不在线', '等对方上线后再邀请')
        return
    }
    busy.value = `invite-${friend.deviceId}`
    const error = await online.inviteFriend(friend.deviceId)
    busy.value = ''
    if (error) {
        ui.pushToast(onlineErrorText('', error))
        return
    }
    if (!invitedIds.value.includes(friend.deviceId)) invitedIds.value = [...invitedIds.value, friend.deviceId]
    ui.pushToast('已发出邀请', friend.name || '修行者')
}

function focusInviteList(): void {
    highlightInvite.value = true
    friendListRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => {
        highlightInvite.value = false
    }, 2200)
}

async function createRoom(): Promise<void> {
    busy.value = 'create'
    const error = await online.createRoom(roomPassphrase.value || undefined)
    busy.value = ''
    if (error) ui.pushToast(onlineErrorText('', error))
    else {
        ui.pushToast('房间已建立', '把房间码告诉道友即可加入', 'success')
        roomPassphrase.value = ''
    }
}

async function joinRoom(): Promise<void> {
    if (joinCode.value.length < 4) {
        ui.pushToast('房间码还不完整', '请确认后再加入')
        return
    }
    busy.value = 'join'
    const error = await online.joinRoom({ roomCode: joinCode.value, passphrase: joinPassphrase.value || undefined })
    busy.value = ''
    if (error) ui.pushToast(onlineErrorText('', error))
    else {
        ui.pushToast('已加入房间', '', 'success')
        joinCode.value = ''
        joinPassphrase.value = ''
    }
}

async function leaveRoom(): Promise<void> {
    busy.value = 'leave'
    await online.leaveRoom()
    busy.value = ''
    ui.pushToast('已离开房间')
}

async function dissolveRoom(): Promise<void> {
    dissolveOpen.value = false
    busy.value = 'dissolve'
    await online.dissolveRoom()
    busy.value = ''
    ui.pushToast('房间已解散')
}

async function acceptInvite(): Promise<void> {
    const invite = friendInvite.value
    if (!invite) return
    if (inRoom.value) await online.leaveRoom()
    busy.value = 'accept-invite'
    const error = await online.joinRoom({ roomCode: invite.roomCode })
    busy.value = ''
    online.setInvite(null)
    if (error) ui.pushToast(onlineErrorText('', error))
    else ui.pushToast('已加入道友的房间', invite.roomCode, 'success')
}

function dismissInvite(): void {
    online.setInvite(null)
}

onMounted(async () => {
    serverUrl.value = String(app.settings?.onlineServerUrl ?? '')
    await online.refresh()
    await online.loadFriends()
    await online.loadFriendRequests()
})
</script>

<template>
    <div>
        <PageHeader title="修行房" subtitle="和几位好友，各修各的，也彼此照见">
            <template #actions>
                <AppButton v-if="connected" variant="ghost" size="sm" @click="disconnectRelay">断开联机</AppButton>
            </template>
        </PageHeader>

        <div class="page-content room-view">
            <div class="room-left">
            <SectionCard title="我的修行号" subtitle="把这串号码告诉道友，对方即可向你发来申请">
                <div class="identity">
                    <div class="identity__code">
                        <span class="identity__value mono">{{ myCode }}</span>
                        <AppButton size="sm" variant="secondary" @click="copyCode">复制</AppButton>
                    </div>
                    <span class="state" :class="`state--${online.state}`">{{ stateLabel }}</span>
                </div>
            </SectionCard>

            <SectionCard v-if="!connected" title="连接中继服务" subtitle="连接后即可添加道友、进入修行房">
                <div class="connect-row">
                    <span class="connect-address">{{ serverUrl || '还没有配置中继地址' }}</span>
                    <AppButton :loading="busy === 'connect'" @click="connectRelay">连接中继</AppButton>
                </div>
                <p v-if="!serverUrl" class="muted-note">可到「修行设置」里填写服务器地址后再连接。</p>
                <p v-if="online.status?.error" class="room-error">{{ online.status.error }}</p>
            </SectionCard>

            <template v-if="connected">
                <div v-if="friendInvite" class="invite-banner">
                    <span class="invite-banner__text">{{ friendInvite.fromName }} 邀你加入修行房 <b class="mono">{{ friendInvite.roomCode }}</b></span>
                    <AppButton size="sm" :loading="busy === 'accept-invite'" @click="acceptInvite">入房</AppButton>
                    <AppButton size="sm" variant="ghost" @click="dismissInvite">稍后</AppButton>
                </div>

                <SectionCard title="道友" subtitle="按修行号互加，随时邀约同修">
                    <div class="add-friend">
                        <TextInput :model-value="friendCodeInput" placeholder="输入 6 位修行号" :maxlength="6" @update:model-value="onFriendCodeInput" @enter="sendFriendRequest" />
                        <AppButton :loading="busy === 'friend-add'" @click="sendFriendRequest">发送申请</AppButton>
                    </div>

                    <div v-if="requests.length > 0" class="requests">
                        <h3 class="sub-title">待处理申请</h3>
                        <ul class="request-list">
                            <li v-for="request in requests" :key="request.fromDeviceId" class="request">
                                <div class="request__main">
                                    <span class="request__name">{{ request.name || '修行者' }}</span>
                                    <span class="request__meta">{{ request.titleM || request.titleF || '修行者' }} · <span class="mono">{{ request.friendCode }}</span> · {{ relativeTime(request.createdAt) }}</span>
                                </div>
                                <AppButton size="sm" :loading="busy === `accept-${request.fromDeviceId}`" @click="acceptRequest(request)">接受</AppButton>
                                <AppButton size="sm" variant="ghost" :loading="busy === `reject-${request.fromDeviceId}`" @click="rejectRequest(request)">拒绝</AppButton>
                            </li>
                        </ul>
                    </div>

                    <div ref="friendListRef" class="friends" :class="{ 'friends--highlight': highlightInvite }">
                        <h3 class="sub-title">我的道友</h3>
                        <ul v-if="friends.length > 0" class="friend-list">
                            <li v-for="friend in friends" :key="friend.deviceId" class="friend">
                                <span class="friend__dot" :class="{ 'friend__dot--online': friend.online }" />
                                <div class="friend__main">
                                    <span class="friend__name">{{ friend.name || '修行者' }}</span>
                                    <span class="friend__meta">{{ friend.titleM || friend.titleF || '修行者' }} · <span class="mono">{{ friend.friendCode }}</span></span>
                                </div>
                                <span class="friend__state">{{ friend.online ? '在线' : '离线' }}</span>
                                <AppButton v-if="inRoom" size="sm" variant="secondary" :disabled="!friend.online" :loading="busy === `invite-${friend.deviceId}`" :title="friend.online ? '' : '当前不在线'" @click="inviteFriend(friend)">
                                    {{ invitedIds.includes(friend.deviceId) ? '已邀请' : '邀入房' }}
                                </AppButton>
                            </li>
                        </ul>
                        <p v-else class="muted-note">还没有道友，输入对方的修行号发个申请吧</p>
                    </div>
                </SectionCard>
            </template>
            </div>

            <aside class="room-right">
                <template v-if="connected">
                    <div v-if="!inRoom" class="room-entry">
                        <SectionCard title="立一间房" subtitle="生成房间码，邀好友同修">
                            <div class="inline-row">
                                <TextInput v-model="roomPassphrase" placeholder="房间口令（可选）" />
                                <AppButton :loading="busy === 'create'" @click="createRoom">立一间房</AppButton>
                            </div>
                        </SectionCard>
                        <SectionCard title="加入房间" subtitle="输入房间码即可">
                            <div class="inline-col">
                                <TextInput :model-value="joinCode" placeholder="房间码，如 ABC234" :maxlength="8" @update:model-value="onJoinCodeInput" />
                                <TextInput v-model="joinPassphrase" placeholder="口令（若房间有）" />
                                <AppButton :loading="busy === 'join'" @click="joinRoom">加入房间</AppButton>
                            </div>
                        </SectionCard>
                    </div>
                    <template v-else>
                        <div class="room-card">
                            <div class="room-card__code">
                                <span class="room-card__label">房间码</span>
                                <button type="button" class="room-card__value mono serif" @click="copyRoomCode">{{ online.roomCode }}</button>
                                <span class="room-card__hint">点击复制 · {{ members.length }} 人在房 · {{ isHost ? '房主' : '成员' }}</span>
                            </div>
                            <div class="room-card__actions">
                                <AppButton size="sm" variant="secondary" @click="focusInviteList">邀请道友</AppButton>
                                <AppButton size="sm" variant="ghost" :loading="busy === 'leave'" @click="leaveRoom">离开房间</AppButton>
                                <AppButton v-if="isHost" size="sm" variant="danger" @click="dissolveOpen = true">解散房间</AppButton>
                            </div>
                        </div>

                        <SectionCard title="在线摘要" subtitle="此账号的联机状态">
                            <div class="online-summary">
                                <div class="online-summary__row"><span>连接状态</span><b>{{ stateLabel }}</b></div>
                                <div class="online-summary__row"><span>在线好友</span><b>{{ friends.filter((f) => f.online).length }}</b></div>
                                <div class="online-summary__row"><span>当前房间</span><b class="mono">{{ online.roomCode || '未入房' }}</b></div>
                            </div>
                        </SectionCard>

                        <RoomInteraction />
                    </template>
                </template>
                <SectionCard v-else title="房间" subtitle="连接中继后可建房或加入">
                    <p class="muted-note">先连接中继，再与道友同修。</p>
                </SectionCard>
            </aside>

            <ConfirmDialog :visible="dissolveOpen" title="解散房间" message="解散后房间内的道友都会离开，房间码随即失效。" confirm-label="解散" danger @confirm="dissolveRoom" @cancel="dissolveOpen = false" />
        </div>
    </div>
</template>

<style scoped>
.room-view {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
    gap: var(--gutter);
    align-items: start;
}

.room-left,
.room-right {
    display: flex;
    flex-direction: column;
    gap: var(--gutter);
    min-width: 0;
}

@media (max-width: 1199px) {
    .room-view {
        grid-template-columns: minmax(0, 1fr);
    }
}

.identity {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    flex-wrap: wrap;
}

.identity__code {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
}

.identity__value {
    font-size: var(--fs-page);
    font-weight: 600;
    letter-spacing: 0.16em;
    color: var(--ink);
}

.state {
    font-size: var(--fs-micro);
    padding: 3px 10px;
    border-radius: var(--r-pill);
    border: 1px solid var(--line);
    color: var(--muted);
}

.state--connected {
    color: var(--green-deep);
    background: var(--green-soft);
    border-color: var(--green-line);
}

.state--connecting,
.state--reconnecting {
    color: var(--gold-deep);
    background: var(--gold-soft);
    border-color: var(--gold);
}

.connect-row {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    flex-wrap: wrap;
}

.connect-address {
    flex: 1;
    min-width: 180px;
    font-size: var(--fs-note);
    color: var(--text-2);
    word-break: break-all;
}

.room-error {
    margin-top: var(--sp-2);
    font-size: var(--fs-note);
    color: var(--danger);
}

.muted-note {
    margin-top: var(--sp-2);
    font-size: var(--fs-note);
    color: var(--muted-2);
    line-height: 1.7;
}

.invite-banner {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    flex-wrap: wrap;
    padding: var(--sp-3) var(--sp-4);
    border-radius: var(--r-btn);
    background: var(--gold-soft);
    border: 1px solid var(--gold);
}

.invite-banner__text {
    flex: 1;
    font-size: var(--fs-note);
    color: var(--ink);
}

.add-friend {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    flex-wrap: wrap;
}

.add-friend :deep(input) {
    flex: 1;
    min-width: 180px;
}

.sub-title {
    margin: var(--sp-4) 0 var(--sp-2);
    font-size: var(--fs-note);
    font-weight: 600;
    color: var(--muted);
    letter-spacing: 0.06em;
}

.request-list,
.friend-list {
    display: flex;
    flex-direction: column;
    gap: var(--sp-1);
}

.request,
.friend {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    padding: 8px 10px;
    border-radius: var(--r-btn);
    background: var(--surface-2);
    border: 1px solid var(--line-soft);
}

.request__main,
.friend__main {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.request__name,
.friend__name {
    font-size: var(--fs-body);
    color: var(--ink);
}

.request__meta,
.friend__meta {
    font-size: var(--fs-micro);
    color: var(--muted);
}

.friend__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--muted-2);
}

.friend__dot--online {
    background: var(--green);
}

.friend__state {
    font-size: var(--fs-micro);
    color: var(--muted);
}

.friends--highlight {
    outline: 2px solid var(--gold);
    outline-offset: 4px;
    border-radius: var(--r-btn);
    background: var(--gold-soft);
    transition: background var(--t-fast) var(--ease);
}

.room-entry {
    display: flex;
    flex-direction: column;
    gap: var(--gutter);
}

.room-entry > .section-card {
    width: 100%;
}

.inline-row {
    flex-wrap: nowrap;
}

.inline-row :deep(input) {
    min-width: 0;
    flex: 1;
}

.inline-col .inline-row {
    flex-direction: column;
    align-items: stretch;
}

.online-summary {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
}

.online-summary__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
    font-size: var(--fs-sm);
    color: var(--muted);
}

.online-summary__row b {
    color: var(--ink);
    font-weight: var(--fw-medium);
}

.inline-row {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    flex-wrap: wrap;
}

.inline-row :deep(input) {
    flex: 1;
    min-width: 150px;
}

.inline-col {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
}

.room-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    flex-wrap: wrap;
    padding: var(--sp-4) var(--sp-5);
    border-radius: var(--r-card);
    background: var(--green-soft);
    border: 1px solid var(--green-line);
}

.room-card__code {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.room-card__label {
    font-size: var(--fs-micro);
    color: var(--green-deep);
    letter-spacing: 0.1em;
}

.room-card__value {
    font-size: var(--fs-page);
    font-weight: 600;
    color: var(--ink);
    letter-spacing: 0.12em;
}

.room-card__hint {
    font-size: var(--fs-micro);
    color: var(--muted);
}

.room-card__actions {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
    flex-wrap: wrap;
}

@media (max-width: 960px) {
    .room-entry {
        grid-template-columns: 1fr;
    }
}
</style>