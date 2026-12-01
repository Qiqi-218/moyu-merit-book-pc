<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import PageHeader from '@/components/layout/PageHeader.vue'
import Segmented from '@/components/common/Segmented.vue'
import AppButton from '@/components/common/AppButton.vue'
import Badge from '@/components/common/Badge.vue'
import ProgressBar from '@/components/common/ProgressBar.vue'
import TagChip from '@/components/common/TagChip.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import Modal from '@/components/common/Modal.vue'
import Select from '@/components/common/Select.vue'
import { useEventsStore } from '@/stores/events'
import { useTodayStore } from '@/stores/today'
import { useUiStore } from '@/stores/ui'
import type { EventDetail, EventKind, EventSort } from '@shared/types/dto'
import { addDays } from '@shared/dateUtils'
import type { EventStatus } from '@shared/types/models'
import { EVENT_KIND_LABEL, EVENT_STATUS_LABEL, TARGET_UNIT_LABEL } from '@shared/constants'

const router = useRouter()
const events = useEventsStore()
const today = useTodayStore()
const ui = useUiStore()

const searchRef = ref<HTMLInputElement | null>(null)
const keyword = ref(events.query.keyword)
const deleteTarget = ref<EventDetail | null>(null)
const busyId = ref('')
const batchOpen = ref(false)
const batchBusy = ref<'' | 'reschedule' | 'archive' | 'copy'>('')

const kindOptions = computed(() => [
  { value: 'todo', label: EVENT_KIND_LABEL['todo'] ?? '待办', count: events.countsByKind.todo },
  { value: 'habit', label: EVENT_KIND_LABEL['habit'] ?? '习惯', count: events.countsByKind.habit },
  { value: 'principle', label: EVENT_KIND_LABEL['principle'] ?? '原则', count: events.countsByKind.principle }
])

const statusOptions = [
  { value: 'all', label: '全部状态' },
  { value: 'active', label: '修行中' },
  { value: 'paused', label: '已暂停' },
  { value: 'ended', label: '已结束' }
]

const sortOptions = [
  { value: 'recent', label: '最近创建' },
  { value: 'completed', label: '最近完成' },
  { value: 'progress', label: '进度' }
]

const tagOptions = computed(() => [
  { value: 'all', label: '全部标签' },
  ...events.tags.filter((item) => item.kind === 'activity').map((item) => ({ value: item.id, label: item.name }))
])

const statusValue = computed(() => events.query.status ?? 'all')
const tagValue = computed(() => events.query.tagId ?? 'all')

const emptyText = computed(() => {
  if (events.query.kind === 'todo') return { title: '还没有待办', desc: '先立一桩今天想完成的小事。' }
  if (events.query.kind === 'habit') return { title: '还没有习惯', desc: '从一个轻一点的习惯开始，不必求满分。' }
  return { title: '还没有原则', desc: '写下一句想提醒自己的话，只作参照。' }
})

function rowState(event: EventDetail): 'active' | 'done' | 'idle' {
  if (event.todayInstance?.status === 'completed') return 'done'
  if (event.status === 'paused' || event.status === 'ended') return 'idle'
  return 'active'
}

function onKind(value: string): void {
  void events.setKind(value as EventKind)
}

function onStatus(value: string): void {
  void events.setStatus(value === 'all' ? undefined : (value as EventStatus))
}

function onTag(value: string): void {
  void events.setTag(value === 'all' ? undefined : value)
}

function onSort(value: string): void {
  void events.setSort(value as EventSort)
}

function focusSearch(): void {
  searchRef.value?.focus()
}

function onSearchKey(event: KeyboardEvent): void {
  if (event.key === 'Enter') void events.setKeyword(keyword.value.trim())
}

function onGlobalKey(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault()
    focusSearch()
  }
}

watch(keyword, (value) => {
  if (value.trim() === '') void events.setKeyword('')
})

async function runBatch(action: 'reschedule' | 'archive' | 'copy'): Promise<void> {
  const date = today.businessDate
  if (!date) {
    ui.pushToast('今日日期尚未就绪', '请先回到首页加载今日课业。')
    return
  }
  batchBusy.value = action
  try {
    const outcome = action === 'reschedule'
      ? await window.moyu.instances.batchReschedule({ fromDate: addDays(date, -1), toDate: date })
      : action === 'archive'
        ? await window.moyu.instances.batchArchive({ beforeDate: date })
        : await window.moyu.instances.copyLastWeek({ sourceDate: addDays(date, -7), targetDate: date })
    if (!outcome.ok) {
      ui.pushToast(outcome.error.message, outcome.error.hint)
      return
    }
    const labels = { reschedule: '已顺延未完成待办', archive: '已收起过去的已完成课业', copy: '已复制上周安排' }
    ui.pushToast(labels[action], `影响 ${outcome.data.affected} 条`, 'success')
    batchOpen.value = false
    await events.load()
    await today.load(date)
  } finally {
    batchBusy.value = ''
  }
}

async function checkIn(event: EventDetail): Promise<void> {
  const instance = event.todayInstance
  if (!instance) {
    ui.pushToast('今日课业尚未生成', '请回首页生成今日课业。')
    return
  }
  busyId.value = event.id
  const success = await today.checkIn(instance.id)
  busyId.value = ''
  if (success) {
    ui.pushToast('已记一笔', '进度与功德已更新。', 'success')
    await events.load()
  }
}

function goTimer(event: EventDetail): void {
  const query = event.todayInstance ? { instanceId: event.todayInstance.id } : undefined
  void router.push({ path: '/timer', query })
}

async function changeStatus(event: EventDetail, next: EventStatus): Promise<void> {
  busyId.value = event.id
  const result = await window.moyu.events.changeStatus(event.id, next)
  busyId.value = ''
  if (result.ok) {
    ui.pushToast('已更新状态', `现在为${EVENT_STATUS_LABEL[next] ?? next}`)
    await events.load()
  } else {
    ui.pushToast(result.error.message, result.error.hint)
  }
}

function askDelete(event: EventDetail): void {
  deleteTarget.value = event
}

async function confirmDelete(): Promise<void> {
  const target = deleteTarget.value
  deleteTarget.value = null
  if (!target) return
  const result = await window.moyu.events.remove(target.id, true)
  if (result.ok) {
    ui.pushToast('事项已删除', '历史记录仍可在卷宗中追溯。')
    await events.load()
  } else {
    ui.pushToast(result.error.message, result.error.hint)
  }
}

let offDataChanged: (() => void) | null = null

onMounted(async () => {
  window.addEventListener('keydown', onGlobalKey)
  offDataChanged = window.moyu.on.dataChanged((payload) => {
    if (payload.scope === 'events') void events.load()
  })
  await events.loadTags()
  await events.load()
})

onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalKey)
  offDataChanged?.()
})
</script>

<template>
  <div>
    <PageHeader title="修行事项" subtitle="待办 · 习惯 · 原则">
      <template #actions>
        <input
          ref="searchRef"
          v-model="keyword"
          class="events__search"
          type="search"
          placeholder="搜索事项（Ctrl+F）"
          aria-label="搜索修行事项"
          @keydown="onSearchKey"
        />
        <AppButton variant="ghost" @click="batchOpen = true">批量整理</AppButton>
      </template>
    </PageHeader>

    <div class="page-content">
      <div class="events__toolbar">
        <Segmented :model-value="events.query.kind" :options="kindOptions" aria-label="事项类型" @update:model-value="onKind" />
        <div class="events__filters">
          <Select :model-value="statusValue" :options="statusOptions" aria-label="按状态筛选" @update:model-value="onStatus" />
          <Select :model-value="tagValue" :options="tagOptions" aria-label="按标签筛选" @update:model-value="onTag" />
          <Select :model-value="events.query.sort" :options="sortOptions" aria-label="排序方式" @update:model-value="onSort" />
          <AppButton size="sm" @click="router.push('/events/new')">立一桩修行</AppButton>
        </div>
      </div>

      <div v-if="events.items.length === 0" class="events__empty">
        <EmptyState :title="emptyText.title" :description="emptyText.desc" art="leaf">
          <AppButton @click="router.push('/events/new')">立一桩修行</AppButton>
        </EmptyState>
      </div>

      <ul v-else class="task-rows">
        <li
          v-for="event in events.items"
          :key="event.id"
          class="task-row"
          :class="`task-row--${rowState(event)}`"
        >
          <span class="task-row__bar" aria-hidden="true" />
          <div class="task-row__main" @click="router.push(`/events/${event.id}/edit`)">
            <div class="task-row__title-line">
              <span v-if="rowState(event) === 'done'" class="task-row__check" aria-hidden="true">✓</span>
              <h3 class="task-row__title">{{ event.title }}</h3>
              <Badge v-if="event.kind === 'principle'" variant="gold">参照</Badge>
              <Badge v-else :variant="event.status === 'active' ? 'green' : 'muted'">{{ EVENT_STATUS_LABEL[event.status] ?? event.status }}</Badge>
            </div>
            <div class="task-row__meta">
              <TagChip v-if="event.tagName" :label="event.tagName" />
              <span v-if="event.kind === 'principle'" class="task-row__note">只作参照，不打卡、不计分</span>
              <span v-else class="task-row__progress-text">
                今日 {{ event.todayInstance?.progressValue ?? 0 }} / {{ event.todayInstance?.targetValue ?? event.targetValue }} {{ TARGET_UNIT_LABEL[event.targetUnit] }}
                <template v-if="event.completionRate14 > 0"> · 近 14 天 {{ Math.round(event.completionRate14 * 100) }}%</template>
              </span>
            </div>
            <div v-if="event.kind !== 'principle'" class="task-row__progress">
              <ProgressBar :value="event.todayInstance?.progressRatio ?? 0" :height="4" />
            </div>
          </div>
          <div class="task-row__actions">
            <template v-if="event.kind !== 'principle'">
              <AppButton v-if="event.targetUnit === 'minutes'" variant="ghost" size="sm" @click="goTimer(event)">计时</AppButton>
              <AppButton
                v-else
                size="sm"
                :loading="busyId === event.id"
                :disabled="event.todayInstance?.status === 'completed'"
                @click="checkIn(event)"
              >
                {{ event.todayInstance?.status === 'completed' ? '已了' : '打卡' }}
              </AppButton>
            </template>
            <AppButton variant="text" size="sm" @click="router.push(`/events/${event.id}/edit`)">编辑</AppButton>
            <details v-if="event.kind !== 'principle'" class="more">
              <summary aria-label="更多操作">⋯</summary>
              <div class="more__panel">
                <button v-if="event.status !== 'active'" type="button" @click="changeStatus(event, 'active')">恢复修行</button>
                <button v-if="event.status === 'active'" type="button" @click="changeStatus(event, 'paused')">暂停</button>
                <button type="button" @click="changeStatus(event, 'ended')">结束</button>
                <button type="button" class="more__danger" @click="askDelete(event)">删除</button>
              </div>
            </details>
          </div>
        </li>
      </ul>
    </div>

    <Modal v-if="batchOpen" title="批量整理" :width="460" @close="batchOpen = false">
      <div class="batch">
        <p class="batch__lead">一次性整理近期课业，不改变已经产生的功德。</p>
        <div class="batch__row">
          <div><span class="batch__label">顺延未完成</span><span class="batch__desc">把昨天及更早未完成的待办移到今天</span></div>
          <AppButton size="sm" variant="secondary" :loading="batchBusy === 'reschedule'" @click="runBatch('reschedule')">顺延</AppButton>
        </div>
        <div class="batch__row">
          <div><span class="batch__label">收起已完成</span><span class="batch__desc">把今天之前的已完成待办收进历史</span></div>
          <AppButton size="sm" variant="secondary" :loading="batchBusy === 'archive'" @click="runBatch('archive')">收起</AppButton>
        </div>
        <div class="batch__row">
          <div><span class="batch__label">复制上周安排</span><span class="batch__desc">把上周同一天的课业复制到今天，已存在的不重复</span></div>
          <AppButton size="sm" variant="secondary" :loading="batchBusy === 'copy'" @click="runBatch('copy')">复制</AppButton>
        </div>
        <p class="batch__hint">操作即时生效，已产生的功德流水与判词不会受影响。</p>
      </div>
    </Modal>

    <ConfirmDialog
      :visible="deleteTarget !== null"
      title="删除事项"
      :message="`确认删除「${deleteTarget?.title ?? ''}」？\n事项将被软删除，历史记录仍会保留在卷宗中。`"
      confirm-label="删除"
      danger
      @confirm="confirmDelete"
      @cancel="deleteTarget = null"
    />
  </div>
</template>

<style scoped>
.events__search {
  width: 220px;
  height: 36px;
  padding: 0 var(--sp-3);
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  font-size: var(--fs-sm);
}

.events__search:focus {
  outline: none;
  border-color: var(--green-500);
  box-shadow: var(--focus-ring);
}

.events__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  flex-wrap: wrap;
  margin-bottom: var(--gutter);
}

.events__filters {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  min-width: 0;
  flex-wrap: wrap;
}

.events__filters :deep(.select-wrap) {
  width: 132px;
}

.events__empty {
  min-height: 340px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--r-card);
  box-shadow: var(--shadow-1);
}

.task-rows {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}

.task-row {
  position: relative;
  display: flex;
  align-items: stretch;
  gap: var(--sp-3);
  min-height: 64px;
  padding: var(--sp-3) var(--sp-4) var(--sp-3) var(--sp-4);
  border-radius: var(--r-card);
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-1);
  transition: background var(--dur-1) var(--ease-out), transform var(--dur-1) var(--ease-out),
    box-shadow var(--dur-1) var(--ease-out), border-color var(--dur-1) var(--ease-out);
}

.task-row:hover {
  background: var(--surface-2);
  transform: translateY(-1px);
  box-shadow: var(--shadow-2);
  border-color: var(--line-strong);
}

.task-row__bar {
  position: absolute;
  left: 0;
  top: 10px;
  bottom: 10px;
  width: 3px;
  border-radius: var(--r-pill);
  background: var(--green-500);
}

.task-row--done .task-row__bar {
  background: var(--gold-500);
}

.task-row--idle .task-row__bar {
  background: var(--line-strong);
}

.task-row__main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  cursor: pointer;
}

.task-row__title-line {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  flex-wrap: wrap;
}

.task-row__check {
  color: var(--gold-deep);
  font-weight: var(--fw-semibold);
}

.task-row__title {
  font-size: var(--fs-md);
  font-weight: var(--fw-medium);
  color: var(--ink);
}

.task-row--done .task-row__title {
  color: var(--muted);
}

.task-row--idle .task-row__title {
  color: var(--muted-2);
}

.task-row__meta {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  flex-wrap: wrap;
}

.task-row__note,
.task-row__progress-text {
  font-size: var(--fs-xs);
  color: var(--muted);
}

.task-row__progress {
  max-width: 360px;
}

.task-row__actions {
  display: flex;
  align-items: center;
  gap: var(--sp-1);
  flex-shrink: 0;
}

.more {
  position: relative;
}

.more summary {
  list-style: none;
  width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
  color: var(--muted);
  cursor: pointer;
}

.more summary::-webkit-details-marker {
  display: none;
}

.more summary:hover {
  background: var(--surface-2);
}

.more__panel {
  position: absolute;
  right: 0;
  top: 36px;
  z-index: var(--z-overlay);
  width: 136px;
  padding: var(--sp-1);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--r-sm);
  box-shadow: var(--shadow-2);
  display: flex;
  flex-direction: column;
}

.more__panel button {
  height: 32px;
  padding: 0 var(--sp-2);
  border-radius: var(--r-xs);
  text-align: left;
  font-size: var(--fs-sm);
  color: var(--text-2);
}

.more__panel button:hover {
  background: var(--surface-2);
}

.more__danger {
  color: var(--danger);
}

.batch {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}

.batch__lead {
  font-size: var(--fs-sm);
  line-height: var(--lh-relaxed);
  color: var(--muted);
}

.batch__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  padding: var(--sp-3);
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}

.batch__label {
  display: block;
  font-size: var(--fs-base);
  color: var(--ink);
}

.batch__desc {
  display: block;
  margin-top: 2px;
  font-size: var(--fs-xs);
  color: var(--muted);
}

.batch__hint {
  font-size: var(--fs-xs);
  color: var(--muted-2);
  text-align: center;
}

@media (max-width: 768px) {
  .events__search {
    width: 100%;
  }

  .events__filters {
    width: 100%;
  }

  .events__filters :deep(.select-wrap) {
    width: calc(50% - var(--sp-1));
  }

  .task-row {
    flex-wrap: wrap;
  }

  .task-row__actions {
    width: 100%;
    justify-content: flex-end;
  }
}
</style>