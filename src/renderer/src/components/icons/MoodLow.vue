<!-- 心情·低落：Lucide frown -->
<script setup lang="ts">
import IconBase from './IconBase.vue'
withDefaults(defineProps<{ size?: number; stroke?: number; filled?: boolean }>(), { size: 20, stroke: 1.6, filled: false })
</script>

<template>
    <IconBase :size="size" :stroke="stroke" :filled="filled">
        <path d="M15 10V9" />
        <path d="M9 10V9" />
        <path d="M9 16a5 5 0 016 0" />
        <circle cx="12" cy="12" r="10" />
    </IconBase>
</template>
