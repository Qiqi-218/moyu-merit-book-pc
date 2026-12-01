<script setup lang="ts">
import { useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'

withDefaults(defineProps<{ title: string; subtitle?: string; back?: boolean }>(), { subtitle: '', back: false })

const router = useRouter()
const ui = useUiStore()

function goBack(): void {
  router.back()
}
</script>

<template>
  <header class="page-header">
    <div class="page-header__left">
      <button type="button" class="nav-toggle" aria-label="打开导航" @click="ui.toggleNav()">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <path d="M4 6h12M4 10h12M4 14h12" />
        </svg>
      </button>
      <button v-if="back" type="button" class="back-btn" aria-label="返回上一页" @click="goBack">‹ 返回</button>
      <div class="page-header__heading">
        <h1 class="page-title">{{ title }}</h1>
        <p v-if="subtitle" class="page-header__sub">{{ subtitle }}</p>
      </div>
    </div>
    <div class="page-header__actions">
      <slot name="actions" />
      <slot />
    </div>
  </header>
</template>

<style scoped>
.page-header {
    position: sticky;
    top: 0;
    z-index: var(--z-header);
    height: var(--header-h);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--gutter);
    padding: 0 var(--gutter-lg);
    background: linear-gradient(180deg, var(--bg) 62%, rgba(245, 241, 231, 0));
}

:global([data-theme="night"]) .page-header {
    background: linear-gradient(180deg, var(--bg) 62%, rgba(30, 36, 32, 0));
}

.page-header__left {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    min-width: 0;
}

.page-header__heading {
    min-width: 0;
}

.page-header__sub {
    margin-top: var(--sp-1);
    font-size: var(--fs-sm);
    line-height: var(--lh-snug);
    color: var(--muted);
}

.page-header__actions {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
}

.back-btn {
    height: 32px;
    padding: 0 var(--sp-2);
    border-radius: var(--r-sm);
    color: var(--text-2);
    font-size: var(--fs-sm);
    transition: background-color var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
}

.back-btn:hover {
    background: var(--green-soft);
    color: var(--green-deep);
}

.nav-toggle {
    display: none;
    align-items: center;
    justify-content: center;
    width: var(--touch-min);
    height: var(--touch-min);
    margin-left: calc(var(--sp-1) * -1);
    border-radius: var(--r-sm);
    color: var(--text-2);
    flex: 0 0 auto;
}

.nav-toggle:hover {
    background: var(--green-soft);
    color: var(--green-deep);
}

@media (max-width: 768px) {
    .page-header {
        height: auto;
        min-height: var(--header-h);
        flex-wrap: wrap;
        padding: var(--sp-2) var(--sp-4);
        gap: var(--sp-1);
    }

    .page-header__left {
        flex: 1 1 100%;
    }

    .page-header__actions {
        flex: 1 1 100%;
        justify-content: flex-end;
        flex-wrap: wrap;
    }

    .nav-toggle {
        display: inline-flex;
    }
}
</style>