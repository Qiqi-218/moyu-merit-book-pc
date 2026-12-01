<!-- 一盏茶：Lucide coffee -->
<script setup lang="ts">
import IconBase from './IconBase.vue'
withDefaults(defineProps<{ size?: number; stroke?: number; filled?: boolean }>(), { size: 20, stroke: 1.6, filled: false })
</script>

<template>
    <IconBase :size="size" :stroke="stroke" :filled="filled">
        <path d="M10 2v2" />
        <path d="M14 2v2" />
        <path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1" />
        <path d="M6 2v2" />
    </IconBase>
</template>
