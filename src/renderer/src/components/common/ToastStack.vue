<script setup lang="ts">
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
</script>

<template>
  <div class="toast-stack" aria-live="polite" aria-atomic="false">
    <div v-for="item in ui.toasts" :key="item.id" class="toast" :class="`toast--${item.kind}`" role="status">
      <div class="toast__message">{{ item.message }}</div>
      <div v-if="item.hint" class="toast__hint">{{ item.hint }}</div>
    </div>
  </div>
</template>

<style scoped>
.toast-stack {
  position: fixed;
  top: calc(var(--titlebar-h) + var(--sp-3));
  left: 50%;
  transform: translateX(-50%);
  z-index: var(--z-toast);
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  align-items: center;
  pointer-events: none;
}

.toast {
  min-width: 240px;
  max-width: 460px;
  padding: var(--sp-3) var(--sp-5);
  border-radius: var(--r-sm);
  background: var(--ink);
  color: var(--surface);
  box-shadow: var(--shadow-2);
  animation: toast-in var(--dur-2) var(--ease-out);
}

.toast--success {
  background: var(--green-600);
}

.toast--error {
  background: var(--danger);
}

.toast__message {
  font-size: var(--fs-sm);
  font-weight: var(--fw-medium);
  letter-spacing: 0.01em;
}

.toast__hint {
  margin-top: var(--sp-1);
  font-size: var(--fs-2xs);
  opacity: 0.78;
}

@keyframes toast-in {
  from {
    opacity: 0;
    transform: translateY(-6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>