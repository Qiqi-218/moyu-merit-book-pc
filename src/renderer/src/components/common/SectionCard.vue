<script setup lang="ts">
withDefaults(
  defineProps<{ title?: string; subtitle?: string; flush?: boolean; tone?: 'default' | 'accent' | 'warning' }>(),
  { title: '', subtitle: '', flush: false, tone: 'default' }
)
</script>

<template>
  <section class="section-card" :class="[`section-card--${tone}`, { 'section-card--flush': flush }]">
    <header v-if="title || subtitle || $slots.actions" class="section-card__head">
      <div class="section-card__heading">
        <h2 v-if="title" class="card-title">{{ title }}</h2>
        <p v-if="subtitle" class="section-card__sub">{{ subtitle }}</p>
      </div>
      <div v-if="$slots.actions" class="section-card__actions">
        <slot name="actions" />
      </div>
    </header>
    <slot />
  </section>
</template>

<style scoped>
.section-card {
  padding: var(--sp-5);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--r-card);
  box-shadow: var(--shadow-1);
}

.section-card--flush {
  padding: 0;
}

.section-card--accent {
  border-color: var(--green-line);
  background: linear-gradient(180deg, var(--green-soft), var(--surface) 42%);
}

.section-card--warning {
  border-color: var(--danger-line);
  background: linear-gradient(180deg, var(--danger-soft), var(--surface) 42%);
}

.section-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  margin-bottom: var(--sp-3);
}

.section-card__heading {
  min-width: 0;
}

.section-card__sub {
  margin-top: var(--sp-1);
  font-size: var(--fs-sm);
  line-height: var(--lh-snug);
  color: var(--muted);
}

.section-card__actions {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  flex-shrink: 0;
}
</style>