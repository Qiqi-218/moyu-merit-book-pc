<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import TitleBar from '@/components/layout/TitleBar.vue'
import SideBar from '@/components/layout/SideBar.vue'
import ToastStack from '@/components/common/ToastStack.vue'
import CommandPalette from '@/components/common/CommandPalette.vue'
import UsageGuide from '@/components/common/UsageGuide.vue'
import QuickNote from '@/components/common/QuickNote.vue'
import ReminderDialog from '@/components/common/ReminderDialog.vue'
import { useAppStore } from '@/stores/app'
import { useTodayStore } from '@/stores/today'
import { useTimerStore } from '@/stores/timer'
import { useUiStore } from '@/stores/ui'
import { useAchievementsStore } from '@/stores/achievements'
import { useEventsStore } from '@/stores/events'
import { useSettingsStore } from '@/stores/settings'
import { useOnlineStore } from '@/stores/online'
import { onlineErrorText } from '@/utils/onlineErrorText'

const route = useRoute()
const router = useRouter()
const app = useAppStore()
const today = useTodayStore()
const timer = useTimerStore()
const ui = useUiStore()
const achievements = useAchievementsStore()
const events = useEventsStore()
const settingsStore = useSettingsStore()
const online = useOnlineStore()

const isWeb = document.documentElement.dataset.platform === 'web'

const bare = computed(() => Boolean(route.meta.bare))
const cleanups: Array<() => void> = []
let fullscreen = false

watch(
  () => [app.hasProfile, app.isUnlocked, settingsStore.settings?.guidanceSeen ?? false] as const,
  ([hasProfile, unlocked, seen]) => {
    if (hasProfile && unlocked && !seen) ui.openGuide()
  },
  { immediate: true }
)

watch(
  () => route.fullPath,
  () => {
    if (ui.navOpen) ui.closeNav()
  }
)

watch(
  () => ui.navOpen,
  (open) => {
    document.body.style.overflow = open ? 'hidden' : ''
  }
)

async function hydrateToday(): Promise<void> {
  await app.refresh()
  if (app.today) today.hydrate(app.today)
}

function onKeydown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement | null
  const typing = target ? ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) : false
  const mod = event.ctrlKey || event.metaKey
  if (mod && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    ui.openCommand()
    return
  }
  if (mod && !event.shiftKey && ['1', '2', '3', '4'].includes(event.key)) {
    event.preventDefault()
    const map: Record<string, string> = { '1': '/', '2': '/events', '3': '/timer', '4': '/mind' }
    const path = map[event.key]
    if (path) void router.push(path)
    return
  }
  if (mod && event.key.toLowerCase() === 'n') {
    event.preventDefault()
    void router.push('/events/new')
    return
  }
  if (mod && event.shiftKey && event.key.toLowerCase() === 'd') {
    event.preventDefault()
    void router.push('/mind/diary/new')
    return
  }
  if (event.key === 'F11') {
    event.preventDefault()
    fullscreen = !fullscreen
    void window.moyu.window.setFullscreen(fullscreen)
    return
  }
  if (event.key === 'Escape') {
    if (ui.navOpen) {
      ui.closeNav()
      return
    }
    if (ui.commandOpen) ui.closeCommand()
    return
  }
  if (typing) return
}

onMounted(async () => {
  await app.ensureBootstrap()
  const onUnhandledRejection = (event: PromiseRejectionEvent): void => {
    const reason = event.reason
    const stack = reason && reason.stack ? reason.stack : String(reason)
    console.error('[unhandled-rejection]', stack)
  }
  window.addEventListener('unhandledrejection', onUnhandledRejection)
  cleanups.push(() => window.removeEventListener('unhandledrejection', onUnhandledRejection))
  if (app.today) today.hydrate(app.today)
  await timer.refresh()
  await achievements.load()
  // 启动时若曾开启联机：先刷新服务端状态，仍有会话则只补拉好友，避免重复连接（默认离线不动作）
  if (app.settings?.onlineEnabled && app.settings?.onlineServerUrl) {
    const serverUrl = app.settings.onlineServerUrl
    void (async () => {
      await online.refresh()
      if (online.connected) {
        void online.loadFriends()
        void online.loadFriendRequests()
        return
      }
      const error = await online.connect({ serverUrl })
      if (error) ui.pushToast('未能自动重连修行房', '可稍后在修行房手动连接')
    })()
  }

  cleanups.push(
    window.moyu.on.dataChanged((payload) => {
      if (payload.scope === 'instances' || payload.scope === 'activities') void hydrateToday()
      if (payload.scope === 'events') void events.load()
      if (payload.scope === 'achievements') void achievements.load()
      if (payload.scope === 'settlement') void hydrateToday()
    }),
    window.moyu.on.timerState((state) => timer.hydrate(state)),
    window.moyu.on.settlementCompleted(async () => {
      await hydrateToday()
    }),
    window.moyu.on.titlePromoted((promotion) => {
      ui.pushToast('境界提升', promotion.line === 'mindfulness' ? '正念线更进一步' : '逍遥线更进一步', 'success')
    }),
    window.moyu.on.achievementUnlocked((list) => {
      if (list.length > 0) ui.pushToast('成就解锁', list.map((item) => item.name).join('、'), 'success')
    }),
    window.moyu.on.navigate((payload) => {
      void router.push(payload.route)
    }),
    window.moyu.on.quickNote(() => {
      ui.openQuickNote()
    }),
    window.moyu.on.reminderReview(() => {
      ui.openReminder()
    }),
    window.moyu.on.onlineStatus((status) => {
      online.hydrateStatus(status)
      if (status.state === 'connected') {
        void online.loadFriends()
        void online.loadFriendRequests()
      }
    }),
    window.moyu.on.onlineSnapshot((snapshot) => {
      online.hydrateSnapshot(snapshot)
    }),
    window.moyu.on.onlineFriends((list) => {
      online.hydrateFriends(list)
    }),
    window.moyu.on.onlineFriendRequest((request) => {
      const who = request.fromName || '修行者'
      ui.pushToast(`${who} 发来道友申请`, '去修行房处理', 'info')
      void online.loadFriendRequests()
    }),
    window.moyu.on.onlineFriendRequestsChanged((list) => {
      online.hydrateFriendRequests(list?.requests ?? [])
    }),
    window.moyu.on.onlineFriendInvite((invite) => {
      online.setInvite(invite)
      ui.pushToast('收到道友邀请', `${invite.fromName} 邀请你加入房间`, 'success')
    }),
    window.moyu.on.onlineChat((message) => {
      online.hydrateChat(message)
    }),
    window.moyu.on.onlineAnnounce((announcement) => {
      online.hydrateAnnounce(announcement)
    }),
    window.moyu.on.onlineKicked(() => {
      ui.pushToast('你已被移出房间', '房主移出了本房间')
    }),
    window.moyu.on.onlineHostChanged((payload) => {
      if (payload) online.setHost(payload.hostDeviceId)
    }),
    window.moyu.on.onlineFocusState((focusState) => {
      online.hydrateFocus(focusState)
    }),
    window.moyu.on.onlineTeamProgress((progress) => {
      online.hydrateTeam(progress)
    }),
    window.moyu.on.onlineCheer((event) => {
      ui.pushToast('收到打气', `${event.fromName} ${event.kind === 'flower' ? '送了你一束花' : '给你点了赞'}${event.combo > 1 ? ` · 连击 ${event.combo}` : ''}`, 'success')
    }),
    window.moyu.on.onlineCheerBoard((board) => {
      online.hydrateCheers(board.rows)
    }),
    window.moyu.on.onlineVerdictBoard((board) => {
      online.hydrateVerdicts(board.cards)
    }),
    window.moyu.on.onlineVerdictConsensus((consensus) => {
      online.hydrateConsensus(consensus)
    }),
    window.moyu.on.onlineRoomReport((report) => {
      online.hydrateReport(report)
    }),
    window.moyu.on.onlineDissolved(() => {
      ui.pushToast('房间已解散', '房主结束了本次共修')
    }),
    window.moyu.on.onlineError((error) => {
      ui.pushToast(onlineErrorText(error.code, error.message))
    }),
    window.moyu.on.windowState((state) => {
      fullscreen = state.fullscreen
    }),
    window.moyu.on.error((error) => {
      ui.pushToast(error.message, error.hint ?? '')
    })
  )
  window.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  for (const cleanup of cleanups) cleanup()
  cleanups.length = 0
  window.removeEventListener('keydown', onKeydown)
  if (ui.navOpen) ui.closeNav()
  document.body.style.overflow = ''
})
</script>

<template>
  <div class="app-shell">
    <TitleBar />
    <div class="app-body">
      <SideBar v-if="!bare" :class="{ 'sidebar--open': ui.navOpen }" />
      <div v-if="!bare && ui.navOpen" class="nav-mask" @click="ui.closeNav()" />
      <main class="main-area" aria-label="主内容区">
        <RouterView v-slot="{ Component }">
          <Transition name="page" mode="out-in">
            <component :is="Component" :key="route.fullPath" />
          </Transition>
        </RouterView>
      </main>
    </div>

    <div v-if="app.error" class="error-banner" role="alert">
      <span>本地数据读取未完成：{{ app.error }}</span>
      <button type="button" class="error-banner__btn" @click="app.refresh()">重试</button>
      <button v-if="!isWeb" type="button" class="error-banner__btn" @click="window.moyu.app.openDataDir()">打开数据目录</button>
    </div>

    <ToastStack />
    <CommandPalette v-if="ui.commandOpen" />
    <UsageGuide v-if="ui.guideOpen" />
    <QuickNote v-if="ui.quickNoteOpen" />
    <ReminderDialog v-if="ui.reminderOpen" />
  </div>
</template>


<style scoped>
.app-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}

.app-body {
  flex: 1;
  display: flex;
  min-height: 0;
}

.main-area {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  overflow-x: hidden;
}

.page-enter-active,
.page-leave-active {
  transition: opacity var(--dur-2) var(--ease-out), transform var(--dur-2) var(--ease-out);
}

.page-enter-from {
  opacity: 0;
  transform: translateY(8px);
}

.page-leave-to {
  opacity: 0;
}

.nav-mask {
  position: fixed;
  inset: 0;
  z-index: var(--z-overlay);
  background: var(--overlay);
}

.error-banner {
  position: fixed;
  top: calc(var(--titlebar-h) + 12px);
  left: 50%;
  transform: translateX(-50%);
  z-index: var(--z-toast);
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: 10px 16px;
  border-radius: var(--r-pill);
  background: var(--danger-soft);
  border: 1px solid var(--danger-line);
  color: var(--danger);
  font-size: var(--fs-note);
  box-shadow: var(--shadow-card);
}

.error-banner__btn {
  color: var(--danger);
  font-size: var(--fs-micro);
  text-decoration: underline;
}
</style>