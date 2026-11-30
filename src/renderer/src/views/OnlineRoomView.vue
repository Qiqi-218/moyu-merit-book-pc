<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import SectionCard from '@/components/common/SectionCard.vue'
import AppButton from '@/components/common/AppButton.vue'
import TextInput from '@/components/common/TextInput.vue'

import { useOnlineStore } from '@/stores/online'
import { useAppStore } from '@/stores/app'
import { useUiStore } from '@/stores/ui'
import RoomInteraction from '@/components/online/RoomInteraction.vue'
import { formatDateCN } from '@shared/dateUtils'

const online = useOnlineStore()
const app = useAppStore()
const ui = useUiStore()

const serverUrl = ref('')
const passphrase = ref('')
const joinCode = ref('')
const joinPassphrase = ref('')
const verdictDraft = ref('')
const busy = ref('')
const invisible = ref(false)
const friendCode = ref('')
const friends = computed(() => online.friends)
const friendInvite = computed(() => online.friendInvite)

const connected = computed(() => online.connected)
const inRoom = computed(() => online.inRoom)
const isHost = computed(() => online.isHost)
const members = computed(() => online.members)
const board = computed(() => online.board)
const cards = computed(() => online.cards)

const statusLabel = computed(() => {
  const map: Record<string, string> = { offline: '未连接', connecting: '连接中…', connected: '已连接', reconnecting: '重连中…' }
  return map[online.state] ?? online.state
})

function statusText(status: string): string {
  const map: Record<string, string> = { online: '在线', focus: '专注', rest: '休息', away: '暂离', offline: '连接中断' }
  return map[status] ?? status
}

function maskSeal(seal: string | null): string {
  if (!seal) return '修'
  return seal.slice(-1).toUpperCase()
}

async function addFriend(): Promise<void> {
  const code = friendCode.value.trim()
  if (!code) {
    ui.pushToast('请输入好友码')
    return
  }
  busy.value = 'friend'
  const error = await online.addFriend(code)
  busy.value = ''
  if (error) ui.pushToast(error)
  else {
    ui.pushToast('已添加道友', code, 'success')
    friendCode.value = ''
  }
}

async function removeFriend(deviceId: string): Promise<void> {
  const error = await online.removeFriend(deviceId)
  if (error) ui.pushToast(error)
}

async function inviteFriend(deviceId: string): Promise<void> {
  const error = await online.inviteFriend(deviceId)
  if (error) ui.pushToast(error)
  else ui.pushToast('已发出邀请', '', 'success')
}

async function acceptInvite(): Promise<void> {
  const invite = friendInvite.value
  if (!invite) return
  if (inRoom.value) await online.leaveRoom()
  const error = await online.joinRoom({ roomCode: invite.roomCode })
  online.setInvite(null)
  if (error) ui.pushToast(error)
  else ui.pushToast('已加入道友的房间', invite.roomCode, 'success')
}

function dismissInvite(): void {
  online.setInvite(null)
}

async function doConnect(): Promise<void> {
  if (!serverUrl.value.trim()) {
    ui.pushToast('请填写服务器地址', '例如 ws://127.0.0.1:8080')
    return
  }
  busy.value = 'connect'
  const error = await online.connect({ serverUrl: serverUrl.value.trim() })
  busy.value = ''
  if (error) ui.pushToast(error)
  else ui.pushToast('已发起连接', serverUrl.value.trim(), 'success')
}

async function doDisconnect(): Promise<void> {
  await online.disconnect()
  ui.pushToast('已断开联机')
}

async function doCreate(): Promise<void> {
  busy.value = 'create'
  const error = await online.createRoom(passphrase.value || undefined)
  busy.value = ''
  if (error) ui.pushToast(error)
  else {
    ui.pushToast('房间已建立', '把房间码告诉好友即可加入', 'success')
    passphrase.value = ''
  }
}

async function doJoin(): Promise<void> {
  if (!joinCode.value.trim()) {
    ui.pushToast('请填写房间码')
    return
  }
  busy.value = 'join'
  const error = await online.joinRoom({ roomCode: joinCode.value.trim().toUpperCase(), passphrase: joinPassphrase.value || undefined })
  busy.value = ''
  if (error) ui.pushToast(error)
  else ui.pushToast('已加入房间', '', 'success')
}

async function doLeave(): Promise<void> {
  await online.leaveRoom()
  ui.pushToast('已退出房间')
}

async function doDissolve(): Promise<void> {
  await online.dissolveRoom()
  ui.pushToast('房间已解散')
}

async function syncState(): Promise<void> {
  const delta = app.today?.dayTotals
  const error = await online.sendState({
    status: invisible.value ? 'away' : 'online',
    deltaM: delta?.mindfulnessDelta ?? 0,
    deltaF: delta?.freedomDelta ?? 0,
    titleM: null,
    titleF: null
  })
  if (error) ui.pushToast(error)
  else ui.pushToast(invisible.value ? '已隐身（暂离）' : '状态已同步', '', 'success')
}

async function shareVerdict(): Promise<void> {
  const text = verdictDraft.value.trim()
  if (!text) {
    ui.pushToast('判词内容为空')
    return
  }
  const error = await online.shareCard(text)
  if (error) ui.pushToast(error)
  else {
    ui.pushToast('已分享判词', '', 'success')
    verdictDraft.value = ''
  }
}

function copyRoomCode(): void {
  if (!online.roomCode) return
  void navigator.clipboard?.writeText(online.roomCode)
  ui.pushToast('房间码已复制', online.roomCode, 'success')
}

async function pullTodayVerdict(): Promise<void> {
  const date = app.today?.businessDate
  if (!date) return
  const result = await window.moyu.records.overview({ businessDate: date })
  if (result.ok && result.data.verdict?.text) verdictDraft.value = result.data.verdict.text
}

onMounted(async () => {
  serverUrl.value = String(app.settings?.onlineServerUrl ?? '')
  await online.refresh()
  await online.loadFriends()
  await pullTodayVerdict()
})
</script>

<template>
  <div class="room-view">
    <PageHeader title="修行房" subtitle="和几位好友，各修各的，也彼此照见">
      <template #actions>
        <span class="room-status" :class="`room-status--${online.state}`">{{ statusLabel }}</span>
        <AppButton v-if="connected" variant="ghost" size="sm" @click="doDisconnect">断开联机</AppButton>
      </template>
    </PageHeader>

    <p class="room-tip">
      联机默认关闭；开启后仅同步「在线状态 + 今日双值 + 判词卡」，不会上传手记、行止或任何账本明细。服务器地址示例：<code>ws://127.0.0.1:8080</code>。
    </p>

    <RoomInteraction v-if="connected" />

    <SectionCard v-if="connected" title="道友" subtitle="好友码互加，随时邀请同修">
      <div class="room-connect">
        <TextInput v-model="friendCode" placeholder="输入好友码添加道友" />
        <AppButton size="sm" :loading="busy === 'friend'" @click="addFriend">添加</AppButton>
      </div>
      <div v-if="friendInvite" class="friend-invite">
        <span class="friend-invite__text">{{ friendInvite.fromName }} 邀请你加入房间 <b class="mono">{{ friendInvite.roomCode }}</b></span>
        <AppButton size="sm" @click="acceptInvite">加入</AppButton>
        <AppButton size="sm" variant="ghost" @click="dismissInvite">忽略</AppButton>
      </div>
      <ul v-if="friends.length > 0" class="friend-list">
        <li v-for="friend in friends" :key="friend.deviceId" class="friend">
          <span class="friend__dot" :class="{ 'friend__dot--online': friend.status === 'online' }" />
          <span class="friend__name">{{ friend.name }}</span>
          <span class="friend__meta">{{ friend.titleM || '修行者' }} · {{ friend.status === 'online' ? '在线' : '离线' }}</span>
          <AppButton v-if="inRoom && friend.status === 'online'" size="sm" variant="secondary" @click="inviteFriend(friend.deviceId)">邀请</AppButton>
          <AppButton size="sm" variant="ghost" @click="removeFriend(friend.deviceId)">移除</AppButton>
        </li>
      </ul>
      <p v-else class="room-hint">还没有道友，输入对方好友码添加。</p>
    </SectionCard>

    <template v-if="!connected">
      <SectionCard title="连接中继服务" subtitle="先在本机启动 server/relay，再填入地址">
        <div class="room-connect">
          <TextInput v-model="serverUrl" placeholder="ws://127.0.0.1:8080" />
          <AppButton size="sm" :loading="busy === 'connect'" @click="doConnect">连接</AppButton>
        </div>
        <p v-if="online.status?.error" class="room-error">{{ online.status.error }}</p>
      </SectionCard>
    </template>

    <template v-else-if="!inRoom">
      <div class="room-entry">
        <SectionCard title="立一间房" subtitle="生成房间码，邀好友同修">
          <div class="room-connect">
            <TextInput v-model="passphrase" placeholder="房间口令（可选）" />
            <AppButton size="sm" :loading="busy === 'create'" @click="doCreate">建房</AppButton>
          </div>
          <p class="room-note">口令只用于本房间校验，不会上传到任何账本。</p>
        </SectionCard>
        <SectionCard title="加入好友的房" subtitle="输入房间码即可">
          <div class="room-connect">
            <TextInput v-model="joinCode" placeholder="房间码，如 ABC234" />
            <TextInput v-model="joinPassphrase" placeholder="口令（若房间有）" />
            <AppButton size="sm" :loading="busy === 'join'" @click="doJoin">加入</AppButton>
          </div>
        </SectionCard>
      </div>
    </template>

    <template v-else>
      <div class="room-banner">
        <div class="room-banner__code">
          <span class="room-banner__label">房间码</span>
          <button type="button" class="room-banner__value mono serif" @click="copyRoomCode">{{ online.roomCode }}</button>
          <span class="room-banner__hint">点击复制 · {{ members.length }} 人在房 · {{ isHost ? '你是房主' : '成员' }}</span>
        </div>
        <div class="room-banner__actions">
          <AppButton size="sm" variant="secondary" @click="syncState">{{ invisible ? '取消隐身' : '同步状态' }}</AppButton>
          <button type="button" class="room-toggle" :class="{ 'room-toggle--on': invisible }" @click="invisible = !invisible">
            {{ invisible ? '隐身中' : '隐身' }}
          </button>
          <AppButton v-if="isHost" size="sm" variant="ghost" @click="doDissolve">解散</AppButton>
          <AppButton v-else size="sm" variant="ghost" @click="doLeave">退房</AppButton>
        </div>
      </div>

      <div class="room-grid">
        <SectionCard title="同修" subtitle="房间里的人">
          <div v-if="members.length === 0" class="room-hint">等待同修加入…</div>
          <ul v-else class="member-list">
            <li v-for="member in members" :key="member.deviceId" class="member">
              <span class="member__seal serif">{{ maskSeal(member.seal) }}</span>
              <div class="member__main">
                <span class="member__name">{{ member.name }}</span>
                <span class="member__meta">{{ member.titleM || '修行者' }} · {{ statusText(member.status) }}</span>
              </div>
              <span class="member__delta">
                <b class="mono">{{ member.deltaM }}</b><i>/</i><b class="mono">{{ member.deltaF }}</b>
              </span>
            </li>
          </ul>
        </SectionCard>

        <SectionCard title="功德榜" subtitle="今日双值，只增不减">
          <div v-if="board.length === 0" class="room-hint">同步状态后，榜单会慢慢亮起来。</div>
          <ol v-else class="board-list">
            <li v-for="(row, index) in board" :key="row.deviceId" class="board-row">
              <span class="board-row__rank serif">{{ index + 1 }}</span>
              <span class="board-row__seal serif">{{ maskSeal(row.seal) }}</span>
              <span class="board-row__name">{{ row.name }}</span>
              <span class="board-row__values mono">正念 {{ row.deltaM }} · 逍遥 {{ row.deltaF }}</span>
            </li>
          </ol>
        </SectionCard>
      </div>

      <SectionCard title="分享判词" subtitle="只分享今日这一张，不附带其它记录">
        <div class="room-share">
          <textarea v-model="verdictDraft" class="room-share__input" rows="2" maxlength="500" placeholder="取今日判词，或自己写一句…" />
          <div class="room-share__actions">
            <AppButton size="sm" variant="ghost" @click="pullTodayVerdict">取今日判词</AppButton>
            <AppButton size="sm" @click="shareVerdict">分享</AppButton>
          </div>
        </div>
        <div v-if="cards.length > 0" class="share-cards">
          <div v-for="card in cards" :key="card.deviceId" class="share-card">
            <div class="share-card__head">
              <span class="share-card__name">{{ card.name }}</span>
              <span class="share-card__title">{{ card.titleM || '' }}{{ card.titleF ? ' · ' + card.titleF : '' }}</span>
              <span class="share-card__time mono">{{ formatDateCN(new Date(card.createdAt).toISOString().slice(0, 10)) }}</span>
            </div>
            <p class="share-card__text serif">{{ card.verdictText }}</p>
          </div>
        </div>
      </SectionCard>
    </template>
  </div>
</template>

<style scoped>
.room-view {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}

.room-status {
  font-size: var(--fs-micro);
  padding: 3px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  color: var(--muted);
}

.room-status--connected {
  color: var(--green-deep);
  background: var(--green-soft);
  border-color: var(--green-line);
}

.room-status--connecting,
.room-status--reconnecting {
  color: var(--gold-deep);
  background: var(--gold-soft);
  border-color: var(--gold);
}

.room-tip {
  font-size: var(--fs-note);
  line-height: 1.8;
  color: var(--muted);
  padding: var(--sp-3);
  border-radius: var(--r-btn);
  background: var(--surface-2);
  border: 1px dashed var(--line);
}

.room-tip code {
  color: var(--green-deep);
}

.room-connect {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  flex-wrap: wrap;
}

.room-connect :deep(input) {
  flex: 1;
  min-width: 180px;
}

.room-error {
  margin-top: var(--sp-2);
  font-size: var(--fs-note);
  color: var(--danger);
}

.room-note {
  margin-top: var(--sp-2);
  font-size: var(--fs-micro);
  color: var(--muted-2);
}

.room-entry {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--sp-4);
}

.room-banner {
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

.room-banner__code {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.room-banner__label {
  font-size: var(--fs-micro);
  color: var(--green-deep);
  letter-spacing: 0.1em;
}

.room-banner__value {
  font-size: var(--fs-page);
  font-weight: 600;
  color: var(--ink);
  letter-spacing: 0.12em;
}

.room-banner__hint {
  font-size: var(--fs-micro);
  color: var(--muted);
}

.room-banner__actions {
  display: flex;
  align-items: center;
  gap: var(--sp-1);
}

.room-toggle {
  font-size: var(--fs-note);
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  color: var(--muted);
  background: var(--surface);
}

.room-toggle--on {
  color: var(--gold-deep);
  border-color: var(--gold);
  background: var(--gold-soft);
}

.room-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--sp-4);
}

.room-hint {
  font-size: var(--fs-note);
  color: var(--muted-2);
  padding: var(--sp-3) 0;
}

.member-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.member {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: 8px 10px;
  border-radius: var(--r-btn);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}

.member__seal {
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--gold-soft);
  color: var(--gold-deep);
  border: 1px solid var(--gold);
}

.member__main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.member__name {
  font-size: var(--fs-body);
  color: var(--ink);
}

.member__meta {
  font-size: var(--fs-micro);
  color: var(--muted);
}

.member__delta {
  font-size: var(--fs-note);
  color: var(--muted);
}

.member__delta b {
  color: var(--green-deep);
}

.member__delta i {
  margin: 0 3px;
  color: var(--muted-2);
}

.board-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.board-row {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: 8px 10px;
  border-radius: var(--r-btn);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}

.board-row__rank {
  width: 18px;
  text-align: center;
  color: var(--gold-deep);
}

.board-row__seal {
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--gold-soft);
  color: var(--gold-deep);
  border: 1px solid var(--gold);
  font-size: 12px;
}

.board-row__name {
  flex: 1;
  font-size: var(--fs-body);
  color: var(--ink);
}

.board-row__values {
  font-size: var(--fs-micro);
  color: var(--muted);
}

.room-share {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}

.room-share__input {
  width: 100%;
  padding: var(--sp-3);
  border-radius: var(--r-btn);
  border: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--ink);
  font-family: var(--font-serif);
  font-size: var(--fs-body);
  resize: vertical;
}

.room-share__actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--sp-1);
}

.share-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: var(--sp-3);
  margin-top: var(--sp-3);
}

.share-card {
  padding: var(--sp-3);
  border-radius: var(--r-btn);
  background: var(--gold-soft);
  border: 1px solid var(--gold);
}

.share-card__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--sp-2);
}

.share-card__name {
  font-size: var(--fs-note);
  color: var(--gold-deep);
}

.share-card__title {
  font-size: var(--fs-micro);
  color: var(--muted);
  margin-left: auto;
}

.share-card__time {
  font-size: var(--fs-micro);
  color: var(--muted);
}

.share-card__text {
  margin-top: 6px;
  font-size: var(--fs-body);
  line-height: 1.7;
  color: var(--ink);
}

.friend-invite {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  flex-wrap: wrap;
  margin-top: var(--sp-2);
  padding: var(--sp-2) var(--sp-3);
  border-radius: var(--r-btn);
  background: var(--gold-soft);
  border: 1px solid var(--gold);
}

.friend-invite__text {
  flex: 1;
  font-size: var(--fs-note);
  color: var(--ink);
}

.friend-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: var(--sp-2);
}

.friend {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: 8px 10px;
  border-radius: var(--r-btn);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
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

.friend__name {
  font-size: var(--fs-body);
  color: var(--ink);
}

.friend__meta {
  flex: 1;
  font-size: var(--fs-micro);
  color: var(--muted);
}

@media (max-width: 960px) {
  .room-entry,
  .room-grid {
    grid-template-columns: 1fr;
  }
}
</style>