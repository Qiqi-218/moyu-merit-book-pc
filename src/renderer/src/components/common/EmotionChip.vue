<script setup lang="ts">
import type { Component } from 'vue'

defineProps<{
  emoji?: string
  icon?: Component
  name: string
  color: string
  softColor: string
  active?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{ (event: 'select'): void }>()
</script>

<template>
  <button
    type="button"
    class="emotion-chip"
    :class="{ 'emotion-chip--active': active }"
    :style="active ? { color, borderColor: color, background: softColor } : { color }"
    :aria-pressed="active"
    :disabled="disabled"
    @click="emit('select')"
  >
    <span v-if="icon" class="emotion-chip__icon" aria-hidden="true"><component :is="icon" :size="16" /></span>
    <span v-else-if="emoji" class="emotion-chip__emoji" aria-hidden="true">{{ emoji }}</span>
    <span>{{ name }}</span>
  </button>
</template>

<style scoped>
.emotion-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  font-size: var(--fs-sm);
  transition: background var(--dur-1) var(--ease-out), border-color var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
}

.emotion-chip:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.emotion-chip__icon {
  display: inline-flex;
  align-items: center;
}

.emotion-chip__emoji {
  line-height: 1;
}
</style>