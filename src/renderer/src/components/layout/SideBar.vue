<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import BrandMark from './BrandMark.vue'
import { useAppStore } from '@/stores/app'
import IconHome from '@/components/icons/IconHome.vue'
import IconTasks from '@/components/icons/IconTasks.vue'
import IconMind from '@/components/icons/IconMind.vue'
import IconMood from '@/components/icons/IconMood.vue'
import IconRecords from '@/components/icons/IconRecords.vue'
import IconTimer from '@/components/icons/IconTimer.vue'
import IconRoom from '@/components/icons/IconRoom.vue'
import IconSelf from '@/components/icons/IconSelf.vue'
import IconSettings from '@/components/icons/IconSettings.vue'

const route = useRoute()
const app = useAppStore()

const primary = [
  { path: '/', label: '修身', icon: IconHome },
  { path: '/events', label: '修行事项', icon: IconTasks },
  { path: '/mind', label: '修心', icon: IconMind },
  { path: '/mood', label: '情绪', icon: IconMood },
  { path: '/records', label: '卷宗', icon: IconRecords }
] as const

const secondary = [
  { path: '/timer', label: '番茄钟', icon: IconTimer },
  { path: '/room', label: '修行房', icon: IconRoom },
  { path: '/self', label: '灵台', icon: IconSelf }
] as const

const version = computed(() => app.version?.appVersion ?? '1.0.0')

function isActive(path: string): boolean {
  if (path === '/') return route.path === '/'
  return route.path === path || route.path.startsWith(`${path}/`)
}
</script>

<template>
  <aside class="sidebar">
    <div class="sidebar__brand">
      <BrandMark :size="34" />
      <div class="sidebar__brand-text">
        <strong>摸鱼功德簿</strong>
        <span>MOYU MERIT BOOK</span>
      </div>
    </div>

    <nav class="sidebar__nav" aria-label="主导航">
      <RouterLink
        v-for="item in primary"
        :key="item.path"
        :to="item.path"
        class="nav-item"
        :class="{ 'nav-item--active': isActive(item.path) }"
      >
        <span class="nav-item__icon" aria-hidden="true">
          <component :is="item.icon" :size="20" :filled="isActive(item.path)" />
        </span>
        <span>{{ item.label }}</span>
      </RouterLink>
    </nav>

    <div class="sidebar__foot">
      <RouterLink
        v-for="item in secondary"
        :key="item.path"
        :to="item.path"
        class="nav-sub"
        :class="{ 'nav-sub--active': isActive(item.path) }"
      >
        <span class="nav-item__icon" aria-hidden="true">
          <component :is="item.icon" :size="20" :filled="isActive(item.path)" />
        </span>
        {{ item.label }}
      </RouterLink>

      <RouterLink to="/settings" class="nav-sub" :class="{ 'nav-sub--active': route.path === '/settings' }">
        <span class="nav-item__icon" aria-hidden="true">
          <IconSettings :size="18" :filled="route.path === '/settings'" />
        </span>
        修行设置
      </RouterLink>

      <div class="sidebar__version">版本 {{ version }}</div>
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  width: var(--sidebar-w);
  flex: 0 0 var(--sidebar-w);
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: var(--sp-4) var(--sp-3) var(--sp-4);
  background: var(--surface-2);
  border-right: 1px solid var(--line-soft);
}

.sidebar__brand {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: 0 var(--sp-2) var(--sp-5);
}

.sidebar__brand-text {
  display: flex;
  flex-direction: column;
  line-height: var(--lh-tight);
}

.sidebar__brand-text strong {
  font-family: var(--font-serif);
  font-size: var(--fs-lg);
  font-weight: var(--fw-semibold);
  color: var(--ink);
  letter-spacing: 0.03em;
}

.sidebar__brand-text span {
  margin-top: 2px;
  font-size: 9px;
  letter-spacing: 0.18em;
  color: var(--muted-2);
}

.sidebar__nav {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
}

.nav-item {
  position: relative;
  height: 44px;
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: 0 var(--sp-3);
  border-radius: var(--r-sm);
  color: var(--text-2);
  font-size: var(--fs-base);
  transition: background-color var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
}

.nav-item:hover {
  background: var(--green-soft);
}

.nav-item--active {
  background: var(--green-soft);
  color: var(--green-deep);
  font-weight: var(--fw-medium);
}

.nav-item--active::before {
  content: "";
  position: absolute;
  left: 0;
  top: 10px;
  bottom: 10px;
  width: 3px;
  border-radius: var(--r-seal);
  background: var(--green-500);
}

.nav-item__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: currentColor;
}

.sidebar__foot {
  margin-top: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  border-top: 1px solid var(--line-soft);
  padding-top: var(--sp-3);
}

.nav-sub {
  height: 38px;
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: 0 var(--sp-3);
  border-radius: var(--r-sm);
  color: var(--muted);
  font-size: var(--fs-sm);
  transition: background-color var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
}

.nav-sub:hover {
  background: var(--green-soft);
}

.nav-sub--active {
  color: var(--green-deep);
  background: var(--green-soft);
}

.sidebar__version {
  padding: var(--sp-2) var(--sp-3) 0;
  font-size: var(--fs-2xs);
  color: var(--muted-2);
  letter-spacing: 0.04em;
}

@media (max-width: 768px) {
  .sidebar {
    position: fixed;
    top: var(--titlebar-h);
    bottom: 0;
    left: 0;
    width: min(280px, 84vw);
    flex-basis: auto;
    z-index: var(--z-modal);
    transform: translateX(-100%);
    transition: transform var(--dur-3) var(--ease-out);
    box-shadow: var(--shadow-3);
    border-right: 1px solid var(--line);
  }

  .sidebar--open {
    transform: translateX(0);
  }

  .nav-sub {
    height: var(--touch-min);
  }
}
</style>