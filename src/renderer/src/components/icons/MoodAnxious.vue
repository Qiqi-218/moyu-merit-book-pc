<!-- 心情·焦虑：Lucide angry -->
<script setup lang="ts">
import IconBase from './IconBase.vue'
withDefaults(defineProps<{ size?: number; stroke?: number; filled?: boolean }>(), { size: 20, stroke: 1.6, filled: false })
</script>

<template>
    <IconBase :size="size" :stroke="stroke" :filled="filled">
        <path d="M15 12v-1.584" />
        <path d="M17 10a5 5 0 00-3 1" />
        <path d="M7 10a5 5 0 013 1" />
        <path d="M9 12v-1.584" />
        <path d="M9 17a5 5 0 016.001 0" />
        <circle cx="12" cy="12" r="10" />
    </IconBase>
</template>
