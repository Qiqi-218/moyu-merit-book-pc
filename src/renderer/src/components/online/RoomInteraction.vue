<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import SectionCard from '@/components/common/SectionCard.vue'
import AppButton from '@/components/common/AppButton.vue'
import TextInput from '@/components/common/TextInput.vue'
import { useOnlineStore } from '@/stores/online'
import { useUiStore } from '@/stores/ui'

const online = useOnlineStore()
const ui = useUiStore()

const chatText = ref('')
const announceText = ref('')
const listRef = ref<HTMLElement | null>(null)

const messages = computed(() => online.chatMessages)
const announce = computed(() => online.announce)
const members = computed(() => online.members)
const isHost = computed(() => online.isHost)
const roomCode = computed(() => online.roomCode)

const focus = computed(() => online.focus)
const team = computed(() => online.team)
const cheers = computed(() => online.cheers)
const verdicts = computed(() => online.verdicts)
const consensus = computed(() => online.consensus)
const report = computed(() => online.report)

async function requestReport(): Promise<void> {
  const error = await online.requestRoomReport()
  if (error) ui.pushToast(error)
}

async function likeVerdict(cardId: string): Promise<void> {
  const error = await online.verdictLike(cardId)
  if (error) ui.pushToast(error)
}

async function consensusVerdict(cardId: string): Promise<void> {
  const error = await online.verdictConsensus(cardId)
  if (error) ui.pushToast(error)
  else ui.pushToast('已设为今日共识判词', '', 'success')
}

function favorite(card: { cardId: string } & Record<string, unknown>): void {
  const added = online.toggleFavorite(card as never)
  ui.pushToast(added ? '已收藏判词' : '已取消收藏', '', 'success')
}

function isFav(cardId: string): boolean {
  return online.favorites.some((item) => item.cardId === cardId)
}

async function cheerTo(deviceId: string, kind: 'like' | 'flower'): Promise<void> {
  const error = await online.cheer(deviceId, kind)
  if (error) ui.pushToast(error)
}

function cheerOf(deviceId: string): { likes: number; flowers: number; combo: number } {
  const row = cheers.value.find((item) => item.deviceId === deviceId)
  return { likes: row?.likes ?? 0, flowers: row?.flowers ?? 0, combo: row?.combo ?? 0 }
}
const goalInput = ref('')
const nowTick = ref(Date.now())
let ticker: number | null = null

const focusRemaining = computed(() => {
  const current = focus.value
  if (!current || !current.active) return 0
  return Math.max(0, current.plannedSeconds - Math.floor((nowTick.value - current.startedAt) / 1000))
})

function fmtTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

async function startFocus(minutes: number): Promise<void> {
  const error = await online.startFocus(minutes)
  if (error) ui.pushToast(error)
}

async function stopFocus(): Promise<void> {
  const error = await online.stopFocus()
  if (error) ui.pushToast(error)
}

async function saveGoal(): Promise<void> {
  const value = Number(goalInput.value)
  if (!Number.isFinite(value) || value < 0) return
  const error = await online.setTeamGoal(Math.round(value))
  if (error) ui.pushToast(error)
  else {
    ui.pushToast('组队目标已设置', '', 'success')
    goalInput.value = ''
  }
}

onMounted(() => {
  online.loadFavorites()
  ticker = window.setInterval(() => {
    nowTick.value = Date.now()
  }, 1000)
})

onUnmounted(() => {
  if (ticker !== null) window.clearInterval(ticker)
})

import IconBow from '@/components/icons/IconBow.vue'
import IconLeaf from '@/components/icons/IconLeaf.vue'
import IconCup from '@/components/icons/IconCup.vue'
import IconFlower from '@/components/icons/IconFlower.vue'
import IconFist from '@/components/icons/IconFist.vue'
import IconSmile from '@/components/icons/IconSmile.vue'
import IconTea from '@/components/icons/IconTea.vue'
import IconSpark from '@/components/icons/IconSpark.vue'

const EMOJIS = [
  { value: '🙏', label: '合十', icon: IconBow },
  { value: '🌿', label: '一叶', icon: IconLeaf },
  { value: '☕', label: '茶盏', icon: IconCup },
  { value: '🌸', label: '一朵', icon: IconFlower },
  { value: '💪', label: '鼓舞', icon: IconFist },
  { value: '😊', label: '微笑', icon: IconSmile },
  { value: '🍵', label: '一盏茶', icon: IconTea },
  { value: '✨', label: '微光', icon: IconSpark }
]

async function sendChat(): Promise<void> {
  const text = chatText.value.trim()
  if (!text) return
  const error = await online.sendChat(text)
  if (error) ui.pushToast(error)
  else chatText.value = ''
}

function sendEmoji(emoji: string): void {
  void online.sendChat(emoji)
}

async function publishAnnounce(): Promise<void> {
  const text = announceText.value.trim()
  if (!text) return
  const error = await online.setAnnounce(text)
  if (error) ui.pushToast(error)
  else {
    ui.pushToast('公告已发布', '', 'success')
    announceText.value = ''
  }
}

async function kickMember(deviceId: string): Promise<void> {
  const error = await online.kick(deviceId)
  if (error) ui.pushToast(error)
  else ui.pushToast('已移出成员', '', 'success')
}

async function transferTo(deviceId: string): Promise<void> {
  const error = await online.transferHost(deviceId)
  if (error) ui.pushToast(error)
  else ui.pushToast('已转让房主', '', 'success')
}

function copyInvite(): void {
  if (!roomCode.value) return
  void navigator.clipboard?.writeText(`来和我一起修行吧，房间码：${roomCode.value}`)
  ui.pushToast('邀请已复制', roomCode.value, 'success')
}

watch(messages, async () => {
  await nextTick()
  if (listRef.value) listRef.value.scrollTop = listRef.value.scrollHeight
})
</script>

<template>
  <div class="interaction">
    <div v-if="announce" class="announce">
      <span class="announce__tag">房主公告</span>
      <span class="announce__text">{{ announce.text }}</span>
    </div>

    <SectionCard title="房间互动" subtitle="轻声交流，彼此照见">
      <template #actions>
        <AppButton size="sm" variant="ghost" @click="copyInvite">复制邀请</AppButton>
      </template>

      <div ref="listRef" class="chat-list">
        <p v-if="messages.length === 0" class="chat-empty">还没有人说话，打个招呼吧。</p>
        <div v-for="(msg, index) in messages" :key="index" class="chat-item" :class="{ 'chat-item--system': msg.deviceId === 'system' }">
          <span class="chat-item__name">{{ msg.name }}</span>
          <span class="chat-item__text">{{ msg.text }}</span>
        </div>
      </div>

      <div class="chat-emoji">
        <button v-for="item in EMOJIS" :key="item.value" type="button" class="chat-emoji__btn" :title="item.label" :aria-label="item.label" @click="sendEmoji(item.value)"><component :is="item.icon" :size="18" /></button>
      </div>

      <div class="chat-send">
        <TextInput v-model="chatText" placeholder="说点什么…" />
        <AppButton size="sm" @click="sendChat">发送</AppButton>
      </div>
    </SectionCard>

    <SectionCard title="组队专注" subtitle="一起开始，共享倒计时与进度">
      <div class="focus-panel">
        <div v-if="focus && focus.active" class="focus-active">
          <span class="focus-active__time serif">{{ fmtTime(focusRemaining) }}</span>
          <span class="focus-active__meta">{{ focus.byName }} 发起了组队专注</span>
          <AppButton size="sm" variant="secondary" @click="stopFocus">结束本次</AppButton>
        </div>
        <div v-else class="focus-idle">
          <AppButton size="sm" @click="startFocus(25)">开始 25 分钟</AppButton>
          <AppButton size="sm" variant="secondary" @click="startFocus(45)">开始 45 分钟</AppButton>
        </div>
        <div class="focus-team">
          <span class="focus-team__label">组队累计专注</span>
          <span class="mono">{{ team?.totalMinutes ?? 0 }} 分钟<template v-if="team && team.targetMinutes > 0"> / 目标 {{ team.targetMinutes }}</template></span>
        </div>
        <div v-if="isHost" class="chat-send">
          <TextInput v-model="goalInput" placeholder="设置组队目标分钟（房主）" />
          <AppButton size="sm" variant="ghost" @click="saveGoal">设目标</AppButton>
        </div>
      </div>
    </SectionCard>

    <SectionCard title="同修打气" subtitle="为彼此点赞送花，连击不断">
      <ul v-if="members.length > 0" class="cheer-list">
        <li v-for="member in members" :key="member.deviceId" class="cheer-item">
          <span class="cheer-item__name">{{ member.name }}</span>
          <span class="cheer-item__meta mono">赞 {{ cheerOf(member.deviceId).likes }} · 花 {{ cheerOf(member.deviceId).flowers }}<template v-if="cheerOf(member.deviceId).combo > 1"> · 连击 {{ cheerOf(member.deviceId).combo }}</template></span>
          <AppButton size="sm" variant="secondary" @click="cheerTo(member.deviceId, 'like')">点赞</AppButton>
          <AppButton size="sm" variant="ghost" @click="cheerTo(member.deviceId, 'flower')">送花</AppButton>
        </li>
      </ul>
      <p v-else class="chat-empty">房间里还没有其他人。</p>
    </SectionCard>

    <SectionCard title="联机洞察" subtitle="房间多人周报与组队统计">
      <div class="insight-actions">
        <AppButton size="sm" @click="requestReport">刷新房间周报</AppButton>
      </div>
      <div v-if="report" class="insight">
        <div class="insight__stats">
          <span>正念合计 <b class="mono">{{ report.totalM }}</b></span>
          <span>逍遥合计 <b class="mono">{{ report.totalF }}</b></span>
          <span>组队专注 <b class="mono">{{ report.teamMinutes }}</b> 分<template v-if="report.teamTarget"> / 目标 {{ report.teamTarget }}</template></span>
          <span>判词 <b class="mono">{{ report.verdictCount }}</b> 张</span>
          <span v-if="report.cheerTop">送礼王 <b>{{ report.cheerTop.name }}</b>（{{ report.cheerTop.total }}）</span>
        </div>
        <ul class="insight-list">
          <li v-for="member in report.members" :key="member.deviceId" class="insight-item">
            <span class="insight-item__name">{{ member.name }}</span>
            <span class="insight-item__meta">{{ member.titleM || '修行者' }}</span>
            <span class="mono">正念 {{ member.deltaM }} · 逍遥 {{ member.deltaF }}</span>
          </li>
        </ul>
      </div>
      <p v-else class="chat-empty">点击「刷新房间周报」查看多人数据。</p>
    </SectionCard>

    <SectionCard title="判词墙" subtitle="分享今日判词，为彼此点赞">
      <div v-if="consensus" class="consensus">
        <span class="consensus__tag">今日共识判词</span>
        <span class="consensus__text serif">{{ consensus.verdictText }}</span>
      </div>
      <p v-if="verdicts.length === 0" class="chat-empty">还没有判词上墙，去「分享判词」发一张吧。</p>
      <ul v-else class="verdict-list">
        <li v-for="card in verdicts" :key="card.cardId" class="verdict-item">
          <div class="verdict-item__head">
            <span class="verdict-item__name">{{ card.name }}</span>
            <span class="verdict-item__title">{{ card.titleM || '' }}{{ card.titleF ? ' · ' + card.titleF : '' }}</span>
          </div>
          <p class="verdict-item__text serif">{{ card.verdictText }}</p>
          <div class="verdict-item__actions">
            <span class="mono">赞 {{ card.likes }}</span>
            <AppButton size="sm" variant="secondary" @click="likeVerdict(card.cardId)">点赞</AppButton>
            <AppButton size="sm" variant="ghost" @click="favorite(card)">{{ isFav(card.cardId) ? '已收藏' : '收藏' }}</AppButton>
            <AppButton v-if="isHost" size="sm" variant="ghost" @click="consensusVerdict(card.cardId)">设为共识</AppButton>
          </div>
        </li>
      </ul>
    </SectionCard>

    <SectionCard v-if="isHost" title="房主管理" subtitle="公告、转让与移出成员">
      <div class="chat-send">
        <TextInput v-model="announceText" placeholder="发布一条房间公告…" />
        <AppButton size="sm" variant="secondary" @click="publishAnnounce">发布公告</AppButton>
      </div>
      <ul v-if="members.length > 0" class="manage-list">
        <li v-for="member in members" :key="member.deviceId" class="manage-item">
          <span class="manage-item__name">{{ member.name }}</span>
          <span class="manage-item__meta">{{ member.titleM || '修行者' }}</span>
          <AppButton size="sm" variant="ghost" @click="transferTo(member.deviceId)">转让房主</AppButton>
          <AppButton size="sm" variant="ghost" @click="kickMember(member.deviceId)">移出</AppButton>
        </li>
      </ul>
    </SectionCard>
  </div>
</template>

<style scoped>
.interaction {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}

.announce {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: var(--sp-2) var(--sp-4);
  border-radius: var(--r-btn);
  background: var(--gold-soft);
  border: 1px solid var(--gold);
}

.announce__tag {
  font-size: var(--fs-micro);
  color: var(--gold-deep);
  letter-spacing: 0.08em;
}

.announce__text {
  font-size: var(--fs-body);
  color: var(--ink);
}

.chat-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 240px;
  overflow-y: auto;
  padding: var(--sp-2);
  border-radius: var(--r-btn);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}

.chat-empty {
  font-size: var(--fs-note);
  color: var(--muted-2);
  text-align: center;
  padding: var(--sp-3) 0;
}

.chat-item {
  display: flex;
  gap: var(--sp-2);
  font-size: var(--fs-body);
  line-height: 1.6;
}

.chat-item__name {
  color: var(--green-deep);
  flex: 0 0 auto;
}

.chat-item__text {
  color: var(--text-2);
  word-break: break-word;
}

.chat-item--system .chat-item__name,
.chat-item--system .chat-item__text {
  color: var(--muted);
}

.chat-emoji {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: var(--sp-2);
}

.chat-emoji__btn {
  min-width: 36px;
  min-height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-btn);
  border: 1px solid var(--line);
  background: var(--surface-2);
  font-size: 16px;
  transition: border-color var(--t-fast) var(--ease);
}

.chat-emoji__btn:hover {
  border-color: var(--green);
}

.chat-send {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  margin-top: var(--sp-2);
}

.chat-send :deep(input) {
  flex: 1;
}

.manage-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: var(--sp-2);
}

.manage-item {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: 6px 10px;
  border-radius: var(--r-btn);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}

.manage-item__name {
  font-size: var(--fs-body);
  color: var(--ink);
}

.manage-item__meta {
  flex: 1;
  font-size: var(--fs-micro);
  color: var(--muted);
}
.focus-panel {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}

.focus-idle {
  display: flex;
  gap: var(--sp-2);
}

.focus-active {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-2) var(--sp-3);
  border-radius: var(--r-btn);
  background: var(--green-soft);
  border: 1px solid var(--green-line);
}

.focus-active__time {
  font-size: var(--fs-page);
  font-weight: 600;
  color: var(--green-deep);
}

.focus-active__meta {
  flex: 1;
  font-size: var(--fs-note);
  color: var(--muted);
}

.focus-team {
  display: flex;
  align-items: baseline;
  gap: var(--sp-2);
  font-size: var(--fs-note);
  color: var(--text-2);
}

.focus-team__label {
  color: var(--muted);
}

.cheer-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cheer-item {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: 6px 10px;
  border-radius: var(--r-btn);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}

.cheer-item__name {
  font-size: var(--fs-body);
  color: var(--ink);
}

.cheer-item__meta {
  flex: 1;
  font-size: var(--fs-micro);
  color: var(--muted);
}

.consensus {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: var(--sp-2) var(--sp-3);
  margin-bottom: var(--sp-2);
  border-radius: var(--r-btn);
  background: var(--gold-soft);
  border: 1px solid var(--gold);
}

.consensus__tag {
  font-size: var(--fs-micro);
  color: var(--gold-deep);
}

.consensus__text {
  font-size: var(--fs-body);
  color: var(--ink);
}

.verdict-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.verdict-item {
  padding: var(--sp-2) var(--sp-3);
  border-radius: var(--r-btn);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}

.verdict-item__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.verdict-item__name {
  font-size: var(--fs-note);
  color: var(--gold-deep);
}

.verdict-item__title {
  font-size: var(--fs-micro);
  color: var(--muted);
}

.verdict-item__text {
  margin: 4px 0;
  font-size: var(--fs-body);
  line-height: 1.7;
  color: var(--ink);
}

.verdict-item__actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--sp-1);
  font-size: var(--fs-micro);
  color: var(--muted);
}

.insight-actions {
  display: flex;
  justify-content: flex-end;
  margin-bottom: var(--sp-2);
}

.insight__stats {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-3);
  padding: var(--sp-2) var(--sp-3);
  border-radius: var(--r-btn);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
  font-size: var(--fs-note);
  color: var(--text-2);
}

.insight__stats b {
  color: var(--green-deep);
}

.insight-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: var(--sp-2);
}

.insight-item {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: 6px 10px;
  border-radius: var(--r-btn);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}

.insight-item__name {
  font-size: var(--fs-body);
  color: var(--ink);
}

.insight-item__meta {
  flex: 1;
  font-size: var(--fs-micro);
  color: var(--muted);
}

</style>