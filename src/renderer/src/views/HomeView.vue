<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import PageHeader from '@/components/layout/PageHeader.vue'
import brandMark from '@/assets/brand-mark.png'
import SectionCard from '@/components/common/SectionCard.vue'
import ProgressBar from '@/components/common/ProgressBar.vue'
import AppButton from '@/components/common/AppButton.vue'
import IconTasks from '@/components/icons/IconTasks.vue'
import IconTimer from '@/components/icons/IconTimer.vue'
import IconMind from '@/components/icons/IconMind.vue'
import IconRecords from '@/components/icons/IconRecords.vue'
import Badge from '@/components/common/Badge.vue'

import EmptyState from '@/components/common/EmptyState.vue'
import Modal from '@/components/common/Modal.vue'
import { useAppStore } from '@/stores/app'
import { useTodayStore } from '@/stores/today'
import { useUiStore } from '@/stores/ui'
import { useAiStore } from '@/stores/ai'
import { isWebPlatform } from '@/utils/platform'
import { personaLabel } from '@/utils/persona'
import type { InstanceView, RecordsOverview } from '@shared/types/dto'
import { GREETINGS, INSTANCE_STATUS_LABEL, TARGET_UNIT_LABEL } from '@shared/constants'
import { formatDateCN } from '@shared/dateUtils'

const router = useRouter()
const app = useAppStore()
const today = useTodayStore()
const ui = useUiStore()
const ai = useAiStore()
const aiVisible = computed(() => isWebPlatform() && app.settings?.aiEnabled !== false)

const overview = ref<RecordsOverview | null>(null)
const detail = ref<InstanceView | null>(null)
const detailOpen = ref(false)

const businessDate = computed(() => today.businessDate || app.today?.businessDate || '')
const dateText = computed(() => (businessDate.value ? formatDateCN(businessDate.value) : ''))
const greeting = computed(() => {
  const hour = new Date().getHours()
  const found = GREETINGS.find((item) => (item.from <= item.to ? hour >= item.from && hour < item.to : hour >= item.from || hour < item.to))
  return found?.text ?? '今日亦可从容'
})
const completedCount = computed(() => today.completedCount)
const totalCount = computed(() => today.totalCount)
const listItems = computed(() => today.instances.slice(0, 4))
const sample = computed(() => app.demoFlag)
const verdictVersion = ref<'plain' | 'elegant'>('plain')
const verdictPlain = computed(() => overview.value?.verdict?.text ?? '且记今日行止，静待判官落笔')
const verdictElegant = computed(() => overview.value?.verdict?.polishedText || verdictPlain.value)
const verdictTextOf = computed(() => (verdictVersion.value === 'elegant' ? verdictElegant.value : verdictPlain.value))
const missing = computed(() => today.missing)
const stats = computed(() => overview.value?.todayStats ?? { records: 0, focusMinutes: 0, restMinutes: 0, emotionKinds: 0 })
const totals = computed(() => overview.value?.totals ?? { mindfulness: today.dayTotals?.mindfulnessTotal ?? 0, freedom: today.dayTotals?.freedomTotal ?? 0 })
const deltas = computed(() => ({
  m: overview.value?.todayDelta.mindfulness ?? today.dayTotals?.mindfulnessDelta ?? 0,
  f: overview.value?.todayDelta.freedom ?? today.dayTotals?.freedomDelta ?? 0
}))

async function loadOverview(): Promise<void> {
  if (!businessDate.value) return
  const result = await window.moyu.records.overview({ businessDate: businessDate.value })
  if (result.ok) overview.value = result.data
}

function sealOf(kind: string): string {
  if (kind === 'todo') return '待'
  if (kind === 'habit') return '习'
  return '则'
}

function statusOf(instance: InstanceView): string {
  return INSTANCE_STATUS_LABEL[instance.status] ?? instance.status
}

function unitOf(instance: InstanceView): string {
  return TARGET_UNIT_LABEL[instance.targetUnit] ?? ''
}

async function check(instance: InstanceView): Promise<void> {
  const success = await today.checkIn(instance.id)
  if (success) ui.pushToast('已记一笔', '进度与功德已更新。', 'success')
}

async function undo(instance: InstanceView): Promise<void> {
  const success = await today.revokeLast(instance.id)
  if (success) ui.pushToast('已撤销', '这笔功德已冲正。')
}

function goTimer(instance: InstanceView): void {
  void router.push({ path: '/timer', query: { instanceId: instance.id } })
}

function openDetail(instance: InstanceView): void {
  detail.value = instance
  detailOpen.value = true
}

async function generate(): Promise<void> {
  const success = await today.generate()
  if (success) {
    ui.pushToast('已生成今日课业', '缺的那几桩已经补齐。', 'success')
    await loadOverview()
  }
}

watch(
  () => today.dayTotals,
  () => {
    void loadOverview()
  }
)

onMounted(async () => {
  if (app.today && !today.businessDate) today.hydrate(app.today)
  await today.load(businessDate.value)
  await loadOverview()
  if (aiVisible.value) {
    await ai.loadPersona()
    await ai.daily()
  }
})
</script>

<template>
  <div>
    <PageHeader title="修身" subtitle="今日修行，自在随心">
      <template #actions>
        <span class="home__date">{{ dateText }}</span>
        <span class="home__shortcut">Ctrl+Shift+S 速记 · Ctrl+K 命令面板</span>
        <AppButton variant="ghost" size="sm" @click="ui.openQuickNote()">速记</AppButton>
      </template>
    </PageHeader>

    <div class="page-content">
      <section class="hero">
        <div class="hero__text">
          <p class="hero__brand">摸鱼功德簿 · MOYU MERIT BOOK</p>
          <p class="hero__greeting">{{ greeting }}</p>
          <h2 class="hero__quote serif">心随境转是凡夫，境随心转是圣贤</h2>
          <p class="hero__meta">今日课业 {{ completedCount }} / {{ totalCount }} 已了</p>
        </div>
        <div class="hero__illus"><img :src="brandMark" alt="摸鱼功德簿" /></div>
      </section>

      <SectionCard title="今日修行" subtitle="正念与逍遥，今日各积一分" class="home-value">
        <div class="tv">
          <div class="tv__side tv__side--mind">
            <span class="tv__label">正念</span>
            <span class="tv__num mono">{{ totals.mindfulness }}</span>
            <span class="tv__delta">今日 {{ deltas.m >= 0 ? '+' : '' }}{{ deltas.m }}</span>
          </div>
          <span class="tv__divider" aria-hidden="true" />
          <div class="tv__side tv__side--free">
            <span class="tv__label">逍遥</span>
            <span class="tv__num mono">{{ totals.freedom }}</span>
            <span class="tv__delta">今日 {{ deltas.f >= 0 ? '+' : '' }}{{ deltas.f }}</span>
          </div>
          <Badge v-if="sample" variant="sample" class="tv__sample">示例</Badge>
        </div>
      </SectionCard>

      <div class="two-col home__grid">
        <div class="stack">
          <SectionCard title="今日课业" subtitle="打卡即记，勿求圆满">
            <template #actions>
              <RouterLink to="/events" class="home__link">全部 ›</RouterLink>
            </template>

            <div v-if="listItems.length === 0">
              <EmptyState title="今日尚无课业" description="先立一桩修行，或为已有事项生成今日课业。">
                <AppButton @click="router.push('/events/new')">立一桩修行</AppButton>
                <AppButton variant="ghost" @click="generate">生成今日课业</AppButton>
              </EmptyState>
            </div>

            <ul v-else class="lesson-list">
              <li v-for="item in listItems" :key="item.id" class="lesson" @click="openDetail(item)">
                <span class="lesson__seal" :class="`lesson__seal--${item.eventKind}`">{{ sealOf(item.eventKind) }}</span>
                <div class="lesson__main">
                  <div class="lesson__top">
                    <span class="lesson__title">{{ item.eventTitle }}</span>
                    <span class="lesson__status">{{ statusOf(item) }}</span>
                  </div>
                  <ProgressBar :value="item.progressRatio" :height="5" />
                  <span class="lesson__progress">{{ item.progressValue }} / {{ item.targetValue }} {{ unitOf(item) }}</span>
                </div>
                <div class="lesson__action" @click.stop>
                  <AppButton v-if="item.status === 'completed'" variant="text" size="sm" @click="undo(item)">已了 · 撤销</AppButton>
                  <AppButton v-else-if="item.targetUnit === 'minutes'" variant="ghost" size="sm" @click="goTimer(item)">计时</AppButton>
                  <AppButton v-else size="sm" :loading="today.pendingId === item.id" @click="check(item)">打卡</AppButton>
                </div>
              </li>
            </ul>

            <div v-if="missing > 0" class="missing-notice">
              <span>还有 {{ missing }} 桩事项未生成今日课业</span>
              <button type="button" class="missing-notice__action" @click="generate">生成今日课业 →</button>
            </div>
          </SectionCard>

          <SectionCard title="今日摘要" subtitle="今天走过的痕迹">
            <div class="summary-grid">
              <div class="summary-item"><strong>{{ stats.records }}</strong><span>记录</span></div>
              <div class="summary-item"><strong>{{ stats.focusMinutes }}</strong><span>专注分钟</span></div>
              <div class="summary-item"><strong>{{ stats.restMinutes }}</strong><span>休息分钟</span></div>
              <div class="summary-item"><strong>{{ stats.emotionKinds }}</strong><span>情绪种数</span></div>
            </div>
          </SectionCard>
        </div>

        <aside class="stack">
          <SectionCard title="今日判词" subtitle="判官落笔">
            <template #actions>
              <AppButton v-if="aiVisible" variant="ghost" size="sm" :loading="ai.loading === 'verdict'" @click="ai.runVerdict()">AI 解读</AppButton>
              <div class="judge__versions" role="group" aria-label="判词版本">
                <button type="button" class="judge__version" :class="{ 'judge__version--active': verdictVersion === 'plain' }" @click="verdictVersion = 'plain'">简</button>
                <button type="button" class="judge__version" :class="{ 'judge__version--active': verdictVersion === 'elegant' }" @click="verdictVersion = 'elegant'">雅</button>
              </div>
              <Badge v-if="sample" variant="sample">示例</Badge>
            </template>
            <div class="judge">

              <div class="judge__main">
                <div class="verdict">
                  <span class="verdict__mark serif">“</span>
                  <p class="verdict__text serif">{{ verdictTextOf }}</p>
                  <span class="verdict__mark verdict__mark--close serif">”</span>
                </div>
                <div class="judge__basis">
                  <span class="judge__basis-item">正念 <b>{{ deltas.m }}</b></span>
                  <span class="judge__basis-item">逍遥 <b>{{ deltas.f }}</b></span>
                  <span class="judge__basis-item">行止 <b>{{ stats.records }}</b> 笔</span>
                  <span class="judge__basis-item">专注 <b>{{ stats.focusMinutes }}</b> 分</span>
                  <span v-if="stats.emotionKinds > 0" class="judge__basis-item">情绪 <b>{{ stats.emotionKinds }}</b> 种</span>
                </div>
              </div>
            </div>
            <div v-if="ai.verdictText" class="ai-verdict">
              <p class="ai-verdict__text">{{ ai.verdictText }}</p>
              <p v-if="ai.verdictSource === 'fallback'" class="ai-verdict__hint">AI 暂时没有回应，先以规则判词相伴。</p>
            </div>
            <RouterLink to="/records/archives" class="home__link">往期判词 ›</RouterLink>
          </SectionCard>

          <SectionCard title="快捷入口" subtitle="常用去处">
            <div class="quick-grid">
              <button type="button" class="quick" @click="router.push('/events')"><IconTasks :size="16" />修行事项</button>
              <button type="button" class="quick" @click="router.push('/timer')"><IconTimer :size="16" />番茄钟</button>
              <button type="button" class="quick" @click="router.push('/mind/diary/new')"><IconMind :size="16" />写手记</button>
              <button type="button" class="quick" @click="router.push('/records')"><IconRecords :size="16" />修行卷宗</button>
            </div>
          </SectionCard>

          <SectionCard v-if="aiVisible" title="今日寄语" subtitle="AI 伴你一日">
            <div class="daily">
              <div class="daily__head">
                <span class="daily__chip">{{ personaLabel(ai.persona) }}</span>
                <span class="daily__tag">今日一句</span>
              </div>
              <p v-if="ai.dailyText" class="daily__text serif">{{ ai.dailyText }}</p>
              <p v-else-if="ai.loading === 'daily'" class="daily__hint">正在生成今日寄语…</p>
              <p v-else class="daily__hint">今日寄语暂未生成，稍后再看。</p>
              <p v-if="ai.dailySource === 'fallback'" class="daily__hint">AI 暂时没有回应，先以规则寄语相伴。</p>
              <p v-else-if="ai.dailySource === 'cache'" class="daily__hint">今日已生成，读自缓存。</p>
            </div>
          </SectionCard>

          <p class="home__footer">且记今日行止，静待判官落笔</p>
        </aside>
      </div>
    </div>

    <Modal v-if="detail && detailOpen" :title="detail.eventTitle" :width="480" @close="detailOpen = false">
      <div class="detail">
        <div class="detail__row"><span>类型</span><strong>{{ detail.eventKind === 'todo' ? '待办' : detail.eventKind === 'habit' ? '习惯' : '原则' }}</strong></div>
        <div class="detail__row"><span>状态</span><strong>{{ statusOf(detail) }}</strong></div>
        <div class="detail__row"><span>进度</span><strong>{{ detail.progressValue }} / {{ detail.targetValue }} {{ unitOf(detail) }}</strong></div>
        <div class="detail__row"><span>标签</span><strong>{{ detail.tagName ?? '未设标签' }}</strong></div>
      </div>
      <template #footer>
        <AppButton variant="text" @click="detailOpen = false">关闭</AppButton>
        <AppButton variant="secondary" @click="router.push(`/events/${detail.eventId}/edit`)">编辑事项</AppButton>
        <AppButton v-if="detail.targetUnit === 'minutes'" variant="ghost" @click="goTimer(detail)">去计时</AppButton>
        <AppButton v-else-if="detail.status !== 'completed'" @click="check(detail)">打卡</AppButton>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.home__date {
  font-size: var(--fs-sm);
  color: var(--text-2);
}

.home__shortcut {
  font-size: var(--fs-2xs);
  color: var(--muted-2);
  border: 1px solid var(--line);
  border-radius: var(--r-pill);
  padding: 2px 10px;
}

.hero {
  position: relative;
  height: 190px;
  border-radius: var(--r-lg);
  overflow: hidden;
  background: var(--green-soft);
  border: 1px solid var(--green-line);
  margin-bottom: var(--gutter);
}

.hero__art {
  position: absolute;
  inset: 0;
  color: var(--green);
}

.hero__text {
  position: relative;
  z-index: 1;
  padding: var(--sp-5) var(--sp-6);
  max-width: 620px;
}

.hero__brand {
  font-size: var(--fs-2xs);
  letter-spacing: 0.18em;
  color: var(--muted);
  margin-bottom: var(--sp-1);
}

.hero__greeting {
  font-size: var(--fs-note);
  color: var(--green-deep);
  letter-spacing: 0.1em;
}

.hero__quote {
  margin-top: var(--sp-2);
  font-family: var(--font-serif);
  font-size: var(--fs-2xl);
  line-height: var(--lh-snug);
  color: var(--ink);
  font-weight: var(--fw-semibold);
  letter-spacing: 0.03em;
}

.hero__meta {
  margin-top: var(--sp-2);
  font-size: var(--fs-note);
  color: var(--text-2);
}

.hero__seal {
  position: absolute;
  right: var(--sp-5);
  bottom: var(--sp-4);
}

.home-value {
  margin-bottom: var(--gutter);
}

.tv {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1px 1fr;
  align-items: center;
  gap: var(--sp-4);
  padding: var(--sp-2) 0;
}

.tv__side {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--sp-1);
}

.tv__label {
  font-size: var(--fs-sm);
  letter-spacing: 0.16em;
  color: var(--muted);
}

.tv__num {
  font-size: var(--fs-display);
  line-height: 1.05;
  font-weight: var(--fw-semibold);
  color: var(--ink);
  letter-spacing: 0.02em;
}

.tv__side--mind .tv__num {
  color: var(--green-700);
}

.tv__side--free .tv__num {
  color: var(--gold-deep);
}

.tv__side--mind .tv__delta {
  color: var(--green-deep);
  background: var(--green-soft);
}

.tv__side--free .tv__delta {
  color: var(--gold-deep);
  background: var(--gold-soft);
}

.tv__delta {
  font-size: var(--fs-2xs);
  color: var(--green-deep);
  padding: 2px 8px;
  border-radius: var(--r-pill);
  background: var(--green-soft);
}

.tv__divider {
  align-self: stretch;
  width: 1px;
  background: var(--line);
}

.tv__sample {
  position: absolute;
  top: 0;
  right: 0;
}

.home__grid {
  align-items: stretch;
}

.home__grid > aside {
  height: 100%;
}

.home__link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 2px;
  font-size: var(--fs-note);
  color: var(--green-deep);
}

.lesson-list {
  display: flex;
  flex-direction: column;
}

.lesson {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-2) var(--sp-1);
  border-radius: var(--r-sm);
  cursor: pointer;
  transition: background var(--dur-1) var(--ease-out);
}

.lesson:hover {
  background: var(--surface-2);
}

.lesson__seal {
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  font-family: var(--font-serif);
  font-size: var(--fs-xs);
  background: var(--green-soft);
  color: var(--green-deep);
  border: 1px solid var(--green-line);
}

.lesson__seal--principle {
  background: var(--gold-soft);
  color: var(--gold-deep);
  border-color: var(--gold);
}

.lesson__main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
}

.lesson__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2);
}

.lesson__title {
  font-size: var(--fs-base);
  color: var(--ink);
}

.lesson__status {
  font-size: var(--fs-2xs);
  color: var(--muted);
}

.lesson__progress {
  font-size: var(--fs-2xs);
  color: var(--muted-2);
}

.lesson__action {
  flex: 0 0 auto;
}

.missing-notice {
  margin-top: var(--sp-3);
  padding-top: var(--sp-3);
  border-top: 1px solid var(--line-soft);
  display: flex;
  justify-content: space-between;
  gap: var(--sp-2);
  font-size: var(--fs-note);
  color: var(--muted);
}

.missing-notice__action {
  color: var(--green-deep);
  font-size: var(--fs-note);
}

.verdict {
  position: relative;
  padding: var(--sp-2) var(--sp-1) var(--sp-4);
}

.verdict__mark {
  font-size: 34px;
  color: var(--green-line);
  line-height: 1;
}

.verdict__mark--close {
  display: block;
  text-align: right;
}

.verdict__text {
  font-family: var(--font-serif);
  font-size: var(--fs-xl);
  line-height: var(--lh-relaxed);
  color: var(--ink);
  letter-spacing: 0.03em;
}

.judge {
  display: flex;
  align-items: flex-start;
  gap: var(--sp-3);
}

.judge__seal {
  position: relative;
  flex: 0 0 64px;
  width: 64px;
  height: 64px;
}

.judge__portrait {
  width: 64px;
  height: 64px;
}

.judge__main {
  flex: 1;
  min-width: 0;
}

.judge__versions {
  display: inline-flex;
  padding: 2px;
  border-radius: var(--r-pill);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}

.judge__version {
  width: 26px;
  height: 22px;
  border-radius: var(--r-pill);
  font-size: var(--fs-2xs);
  color: var(--muted);
  font-family: var(--font-serif);
}

.judge__version--active {
  background: var(--gold-soft);
  color: var(--gold-deep);
}

.judge__basis {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-1);
  margin-top: var(--sp-2);
}

.judge__basis-item {
  font-size: var(--fs-2xs);
  color: var(--muted);
  padding: 3px 9px;
  border-radius: var(--r-pill);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}

.judge__basis-item b {
  color: var(--green-deep);
  font-weight: var(--fw-semibold);
  margin-left: 2px;
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--sp-2);
}

.summary-item {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  padding: var(--sp-2);
  border-radius: var(--r-sm);
  background: var(--surface-2);
}

.summary-item strong {
  font-family: var(--font-mono);
  font-size: var(--fs-xl);
  color: var(--green-deep);
}

.summary-item span {
  font-size: var(--fs-2xs);
  color: var(--muted);
}

.quick-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--sp-2);
}

.quick {
  display: flex;
  align-items: center;
  gap: var(--sp-1);
  height: 44px;
  padding: 0 var(--sp-2);
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
  color: var(--text-2);
  font-size: var(--fs-sm);
  transition: background var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
}

.quick:hover {
  background: var(--green-soft);
  color: var(--green-deep);
}

.home__footer {
  text-align: center;
  font-size: var(--fs-2xs);
  color: var(--muted-2);
  letter-spacing: 0.08em;
}

.detail {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}

.detail__row {
  display: flex;
  justify-content: space-between;
  font-size: var(--fs-base);
  color: var(--muted);
}

.detail__row strong {
  color: var(--ink);
  font-weight: var(--fw-medium);
}

@media (max-width: 1199px) {
  .summary-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 768px) {
  .home__date,
  .home__shortcut {
    display: none;
  }

  .hero {
    height: auto;
    min-height: 180px;
    margin-bottom: var(--sp-4);
  }

  .hero__text {
    padding: var(--sp-4);
    max-width: none;
  }

  .hero__quote {
    font-size: var(--fs-xl);
  }

  .hero__seal {
    right: var(--sp-3);
    bottom: var(--sp-3);
  }

  .hero__seal :deep(svg) {
    width: 44px;
    height: 44px;
  }

  .tv__num {
    font-size: var(--fs-3xl);
  }

  .summary-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.hero__art {
  position: absolute;
  inset: 0;
  background-size: cover;
  background-repeat: no-repeat;
  background-position: right center;
}
.hero__veil {
  position: absolute;
  inset: 0;
  z-index: 0;
  background: linear-gradient(90deg, var(--bg) 34%, rgba(245, 241, 231, 0.7) 60%, rgba(245, 241, 231, 0.15));
}

.hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-7);
  height: 190px;
  padding: 0;
  background: linear-gradient(135deg, var(--surface) 0%, var(--green-soft) 100%);
}
.hero__text {
  flex: 1;
  min-width: 0;
}
.hero__illus {
  flex: 0 0 180px;
  width: 180px;
  height: 150px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  margin-right: var(--sp-6);
}
.hero__illus img {
  max-width: none;
  width: 180px;
  height: 150px;
  object-fit: contain;
  border-radius: var(--r-card);
  box-shadow: var(--shadow-1);
  outline: 1px solid var(--line-soft);
  outline-offset: -1px;
}
@media (max-width: 768px) {
  .hero {
    height: auto;
    min-height: 180px;
  }
  .hero__illus {
    display: none;
  }
  .hero__text {
    max-width: none;
    padding: var(--sp-4);
  }
}
.ai-verdict {
  margin-top: var(--sp-3);
  padding: var(--sp-3);
  border-radius: var(--r-sm);
  background: var(--green-soft);
  border: 1px solid var(--green-line);
}
.ai-verdict__text {
  font-size: var(--fs-sm);
  line-height: var(--lh-relaxed);
  color: var(--ink);
}
.ai-verdict__hint {
  margin-top: var(--sp-1);
  font-size: var(--fs-2xs);
  color: var(--muted);
}
.daily {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.daily__head {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
}
.daily__chip {
  font-size: var(--fs-2xs);
  color: var(--green-deep);
  background: var(--green-soft);
  border: 1px solid var(--green-line);
  border-radius: var(--r-pill);
  padding: 1px 10px;
}
.daily__tag {
  font-size: var(--fs-2xs);
  color: var(--muted-2);
}
.daily__text {
  font-size: var(--fs-sm);
  line-height: var(--lh-relaxed);
  color: var(--ink);
}
.daily__hint {
  font-size: var(--fs-2xs);
  color: var(--muted);
}
</style>