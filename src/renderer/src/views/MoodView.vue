<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import MoodHappy from '@/components/icons/MoodHappy.vue'
import MoodCalm from '@/components/icons/MoodCalm.vue'
import MoodLow from '@/components/icons/MoodLow.vue'
import MoodAnxious from '@/components/icons/MoodAnxious.vue'
import MoodTired from '@/components/icons/MoodTired.vue'

function moodIcon(tagId: string) {
  const id = String(tagId || '')
  if (id.includes('happy') || id.includes('joy')) return MoodHappy
  if (id.includes('anx') || id.includes('worr')) return MoodAnxious
  if (id.includes('tired') || id.includes('exhaust')) return MoodTired
  if (id.includes('low') || id.includes('sad') || id.includes('down')) return MoodLow
  return MoodCalm
}
import PageHeader from '@/components/layout/PageHeader.vue'
import SectionCard from '@/components/common/SectionCard.vue'
import AppButton from '@/components/common/AppButton.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import { useInsightsStore } from '@/stores/insights'
import { formatDateCN, formatShortCN } from '@shared/dateUtils'
import { INTENSITY_LABEL } from '@shared/constants'

const router = useRouter()
const insights = useInsightsStore()

const report = computed(() => insights.mood)
const hasEntries = computed(() => Boolean(report.value && report.value.totalEntries > 0))
const days = computed(() => report.value?.days ?? [])

const chart = computed(() => {
  const width = 640
  const height = 220
  const pad = 24
  const points = days.value
  const step = points.length > 1 ? (width - pad * 2) / (points.length - 1) : width - pad * 2
  const innerH = height - pad * 2
  const coords = points.map((point, index) => {
    const ratio = Math.min(1, Math.max(0, point.intensity / 5))
    return {
      date: point.date,
      x: Math.round(pad + index * step),
      y: Math.round(height - pad - ratio * innerH),
      active: point.count > 0
    }
  })
  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x} ${c.y}`).join(' ')
  const areaPath = coords.length > 0 ? `${linePath} L${coords[coords.length - 1].x} ${height - pad} L${coords[0].x} ${height - pad} Z` : ''
  const labelStep = Math.max(1, Math.floor(points.length / 5))
  const labels = coords
    .filter((c, index) => index % labelStep === 0 || index === coords.length - 1)
    .map((c) => ({ text: formatShortCN(c.date), x: c.x }))
  return { width, height, pad, coords, linePath, areaPath, labels }
})

const distributionTotal = computed(() => report.value?.distribution.reduce((sum, item) => sum + item.count, 0) ?? 0)

const DONUT_PALETTE = ['var(--green-500)', 'var(--gold-500)', 'var(--muted)', 'var(--green-300)', 'var(--gold-300)']

function paletteColor(index: number): string {
  return DONUT_PALETTE[index % DONUT_PALETTE.length]
}

const donut = computed(() => {
  const radius = 54
  const circumference = 2 * Math.PI * radius
  let offset = 0
  const segments = (report.value?.distribution ?? []).map((item, index) => {
    const ratio = distributionTotal.value > 0 ? item.count / distributionTotal.value : 0
    const length = ratio * circumference
    const seg = { key: item.tagId, color: paletteColor(index), dash: `${length} ${circumference - length}`, offset: -offset }
    offset += length
    return seg
  })
  return { radius, circumference, segments }
})

const timeline = computed(() => {
  const groups: Array<{ date: string; label: string; items: NonNullable<typeof report.value>['items'] }> = []
  for (const item of report.value?.items ?? []) {
    const last = groups[groups.length - 1]
    if (last && last.date === item.date) last.items.push(item)
    else groups.push({ date: item.date, label: formatDateCN(item.date), items: [item] })
  }
  return groups
})

function percentOf(count: number): number {
  if (distributionTotal.value <= 0) return 0
  return Math.round((count / distributionTotal.value) * 100)
}

function intensityDots(value: number): number[] {
  return [1, 2, 3, 4, 5].map((level) => (value >= level ? 1 : 0))
}

function openDiary(id: string): void {
  void router.push(`/mind/diary/${id}`)
}

function writeDiary(): void {
  void router.push('/mind/diary/new')
}

onMounted(() => {
  void insights.loadMood(30)
})
</script>

<template>
  <div>
    <PageHeader title="情绪日记" subtitle="记录情绪，也看见自己的节奏">
      <template #actions>
        <AppButton size="sm" @click="writeDiary">记一笔</AppButton>
      </template>
    </PageHeader>

    <div class="page-content mood-view">
      <div class="two-col">
        <SectionCard title="近 30 天情绪强度" subtitle="每一次起伏，都是走过的心情">
          <template #actions>
            <span v-if="report" class="mood-meta">记录 {{ report.activeDays }} 天 · {{ report.totalEntries }} 篇 · 均 {{ report.averageIntensity }}</span>
          </template>
          <div v-if="hasEntries" class="mood-chart">
            <svg :viewBox="`0 0 ${chart.width} ${chart.height}`" preserveAspectRatio="none" role="img" aria-label="近 30 天情绪强度折线图">
              <line :x1="chart.pad" :y1="chart.height - chart.pad" :x2="chart.width - chart.pad" :y2="chart.height - chart.pad" class="mood-chart__axis" />
              <path :d="chart.areaPath" class="mood-chart__area" />
              <path :d="chart.linePath" class="mood-chart__line" />
              <circle v-for="point in chart.coords.filter((c) => c.active)" :key="point.date" :cx="point.x" :cy="point.y" r="3" class="mood-chart__dot" />
            </svg>
            <div class="mood-chart__labels">
              <span v-for="label in chart.labels" :key="label.text + label.x" :style="{ left: `${(label.x / chart.width) * 100}%` }">{{ label.text }}</span>
            </div>
          </div>
          <EmptyState v-else title="这三十天还没有情绪记录" description="写下第一句手记，情绪就开始有了形状。" />
        </SectionCard>

        <SectionCard title="情绪占比" subtitle="这段时间里，你更常处在哪种心情">
          <div v-if="hasEntries && (report?.distribution.length ?? 0) > 0" class="donut-wrap">
            <svg viewBox="0 0 140 140" class="donut" role="img" aria-label="情绪占比环形图">
              <circle cx="70" cy="70" :r="donut.radius" fill="none" stroke="var(--line-soft)" stroke-width="18" />
              <circle
                v-for="seg in donut.segments"
                :key="seg.key"
                cx="70"
                cy="70"
                :r="donut.radius"
                fill="none"
                :stroke="seg.color"
                stroke-width="18"
                :stroke-dasharray="seg.dash"
                :stroke-dashoffset="seg.offset"
                transform="rotate(-90 70 70)"
                stroke-linecap="butt"
              />
              <text x="70" y="66" text-anchor="middle" class="donut__total">{{ report?.totalEntries ?? 0 }}</text>
              <text x="70" y="86" text-anchor="middle" class="donut__unit">篇</text>
            </svg>
            <ul class="donut-legend">
              <li v-for="item in report?.distribution" :key="item.tagId">
                <span class="donut-legend__dot" :style="{ background: item.color }" />
                <span class="donut-legend__name"><component :is="moodIcon(item.tagId)" :size="16" /> {{ item.name }}</span>
                <span class="donut-legend__count mono">{{ percentOf(item.count) }}%</span>
              </li>
            </ul>
          </div>
          <EmptyState v-else title="暂无情绪分布" description="记录时选择一个情绪，这里会慢慢长成你的样子。" />
        </SectionCard>
      </div>

      <SectionCard title="情绪日记" subtitle="按日回看，每一次心情都有出处">
        <template #actions>
          <span v-if="report" class="mood-meta">{{ report.startDate }} — {{ report.endDate }}</span>
        </template>
        <div v-if="hasEntries" class="timeline">
          <div v-for="group in timeline" :key="group.date" class="timeline__group">
            <span class="timeline__date">{{ group.label }}</span>
            <button v-for="item in group.items" :key="item.id" type="button" class="timeline__item" @click="openDiary(item.id)">
              <div class="timeline__head">
                <span class="timeline__tag"><component :is="moodIcon(item.tagId)" :size="14" /> {{ item.tagName }}</span>
                <span class="timeline__dots" aria-hidden="true">
                  <i v-for="(dot, index) in intensityDots(item.intensity)" :key="index" :class="{ 'is-on': dot === 1 }" />
                </span>
                <span class="timeline__level">{{ INTENSITY_LABEL[item.intensity as 1 | 2 | 3 | 4 | 5] ?? '' }}</span>
              </div>
              <p class="timeline__preview">{{ item.preview }}</p>
            </button>
          </div>
        </div>
        <EmptyState v-else title="还没有情绪日记" description="点右上角「记一笔」，写下此刻的心情。" />
      </SectionCard>
    </div>
  </div>
</template>

<style scoped>
.mood-view {
  display: flex;
  flex-direction: column;
  gap: var(--gutter);
}

.mood-meta {
  font-size: var(--fs-2xs);
  color: var(--muted);
}

.mood-chart {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}

.mood-chart svg {
  width: 100%;
  height: 220px;
  overflow: visible;
}

.mood-chart__axis {
  stroke: var(--line);
  stroke-width: 1;
}

.mood-chart__area {
  fill: var(--green-soft);
  opacity: 0.7;
}

.mood-chart__line {
  fill: none;
  stroke: var(--green-600);
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.mood-chart__dot {
  fill: var(--green);
  stroke: var(--surface);
  stroke-width: 1.5;
}

.mood-chart__labels {
  position: relative;
  height: 16px;
  font-size: var(--fs-2xs);
  color: var(--muted-2);
}

.mood-chart__labels span {
  position: absolute;
  transform: translateX(-50%);
  white-space: nowrap;
}

.donut-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-3);
}

.donut {
  width: 160px;
  height: 160px;
}

.donut__total {
  font-family: var(--font-mono);
  font-size: 26px;
  font-weight: var(--fw-semibold);
  fill: var(--ink);
}

.donut__unit {
  font-size: 12px;
  fill: var(--muted);
}

.donut-legend {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}

.donut-legend li {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  font-size: var(--fs-sm);
  color: var(--text-2);
}

.donut-legend__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.donut-legend__name {
  flex: 1;
}

.donut-legend__count {
  font-size: var(--fs-2xs);
  color: var(--muted);
}

.timeline {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}

.timeline__group {
  position: relative;
  padding-left: var(--sp-4);
  border-left: 1px solid var(--line);
}

.timeline__date {
  font-size: var(--fs-xs);
  color: var(--muted);
  letter-spacing: 0.04em;
}

.timeline__item {
  display: block;
  width: 100%;
  text-align: left;
  margin-top: var(--sp-2);
  padding: var(--sp-3);
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
  transition: border-color var(--dur-1) var(--ease-out), background var(--dur-1) var(--ease-out);
}

.timeline__item:hover {
  border-color: var(--green-line);
  background: var(--surface);
}

.timeline__head {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
}

.timeline__tag {
  font-size: var(--fs-2xs);
  color: var(--green-deep);
  padding: 2px 8px;
  border-radius: var(--r-pill);
  background: var(--green-soft);
}

.timeline__dots {
  display: inline-flex;
  gap: 3px;
}

.timeline__dots i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--line);
}

.timeline__dots i.is-on {
  background: var(--green);
}

.timeline__level {
  font-size: var(--fs-2xs);
  color: var(--muted);
}

.timeline__preview {
  margin-top: var(--sp-2);
  font-size: var(--fs-sm);
  line-height: var(--lh-relaxed);
  color: var(--text-2);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

@media (max-width: 768px) {
  .mood-chart svg {
    height: 180px;
  }
}
</style>