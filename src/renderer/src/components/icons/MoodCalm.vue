<!-- 心情·平静：Lucide meh -->
<script setup lang="ts">
import IconBase from './IconBase.vue'
withDefaults(defineProps<{ size?: number; stroke?: number; filled?: boolean }>(), { size: 20, stroke: 1.6, filled: false })
</script>

<template>
    <IconBase :size="size" :stroke="stroke" :filled="filled">
        <path d="M15 10V9" />
        <path d="M8 16h8" />
        <path d="M9 10V9" />
        <circle cx="12" cy="12" r="10" />
    </IconBase>
</template>
