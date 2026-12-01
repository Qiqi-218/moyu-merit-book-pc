<!-- 成就徽章：Lucide award -->
<script setup lang="ts">
import IconBase from './IconBase.vue'
withDefaults(defineProps<{ size?: number; stroke?: number; filled?: boolean }>(), { size: 20, stroke: 1.6, filled: false })
</script>

<template>
    <IconBase :size="size" :stroke="stroke" :filled="filled">
        <path d="m15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526" />
        <circle cx="12" cy="8" r="6" />
    </IconBase>
</template>
