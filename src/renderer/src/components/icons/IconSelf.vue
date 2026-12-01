<!-- 灵台：Lucide user-round -->
<script setup lang="ts">
import IconBase from './IconBase.vue'
withDefaults(defineProps<{ size?: number; stroke?: number; filled?: boolean }>(), { size: 20, stroke: 1.6, filled: false })
</script>

<template>
    <IconBase :size="size" :stroke="stroke" :filled="filled">
        <circle cx="12" cy="8" r="5" />
        <path d="M20 21a8 8 0 0 0-16 0" />
    </IconBase>
</template>
