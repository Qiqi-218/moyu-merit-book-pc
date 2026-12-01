<script setup lang="ts">
import { computed } from 'vue'

type Variant = 'primary' | 'ghost' | 'danger' | 'text' | 'secondary'

const props = withDefaults(
  defineProps<{
    variant?: Variant
    size?: 'sm' | 'md' | 'lg'
    block?: boolean
    disabled?: boolean
    loading?: boolean
    type?: 'button' | 'submit'
  }>(),
  { variant: 'primary', size: 'md', block: false, disabled: false, loading: false, type: 'button' }
)

const emit = defineEmits<{ (event: 'click', value: MouseEvent): void }>()

const classes = computed(() => [
  'app-btn',
  `app-btn--${props.variant}`,
  `app-btn--${props.size}`,
  { 'app-btn--block': props.block, 'app-btn--loading': props.loading }
])

function handleClick(event: MouseEvent): void {
  if (props.disabled || props.loading) {
    event.preventDefault()
    return
  }
  emit('click', event)
}
</script>

<template>
  <button
    :type="type"
    :class="classes"
    :disabled="disabled || loading"
    :aria-busy="loading"
    @click="handleClick"
  >
    <span v-if="loading" class="app-btn__spinner" aria-hidden="true" />
    <span v-else class="app-btn__icon"><slot name="icon" /></span>
    <span class="app-btn__label"><slot /></span>
  </button>
</template>

<style scoped>
.app-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--sp-2);
  height: 40px;
  padding: 0 var(--sp-4);
  border-radius: var(--r-btn);
  font-size: var(--fs-base);
  font-weight: var(--fw-medium);
  letter-spacing: 0.01em;
  white-space: nowrap;
  transition: background-color var(--dur-1) var(--ease-out), border-color var(--dur-1) var(--ease-out),
    color var(--dur-1) var(--ease-out), box-shadow var(--dur-1) var(--ease-out), transform var(--dur-1) var(--ease-out);
}

.app-btn:active:not(:disabled) {
  transform: translateY(1px);
}

.app-btn:focus-visible {
  box-shadow: var(--focus-ring);
}

.app-btn:disabled {
  background: var(--disabled-bg);
  color: var(--disabled-text);
  border-color: transparent;
  cursor: not-allowed;
}

.app-btn__icon:empty {
  display: none;
}

.app-btn--sm {
  height: 32px;
  padding: 0 var(--sp-3);
  font-size: var(--fs-sm);
}

.app-btn--lg {
  height: 44px;
  padding: 0 var(--sp-5);
  font-size: var(--fs-md);
}

.app-btn--block {
  width: 100%;
}

.app-btn--primary {
  background: var(--green-600);
  color: var(--surface);
  box-shadow: var(--shadow-1);
}

.app-btn--primary:hover:not(:disabled) {
  background: var(--green-700);
}

.app-btn--secondary {
  background: var(--surface);
  color: var(--green-deep);
  border: 1px solid var(--line);
}

.app-btn--secondary:hover:not(:disabled) {
  border-color: var(--green-line);
  background: var(--surface-2);
}

.app-btn--ghost {
  background: transparent;
  color: var(--green-deep);
  border: 1px solid var(--green-line);
}

.app-btn--ghost:hover:not(:disabled) {
  background: var(--green-soft);
}

.app-btn--danger {
  background: transparent;
  color: var(--danger);
  border: 1px solid var(--danger-line);
}

.app-btn--danger:hover:not(:disabled) {
  background: var(--danger-soft);
}

.app-btn--text {
  background: transparent;
  color: var(--text-2);
  padding: 0 var(--sp-2);
}

.app-btn--text:hover:not(:disabled) {
  color: var(--green-deep);
  background: var(--green-soft);
}

.app-btn__spinner {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid currentColor;
  border-top-color: transparent;
  animation: app-btn-spin 0.7s linear infinite;
}

@keyframes app-btn-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>