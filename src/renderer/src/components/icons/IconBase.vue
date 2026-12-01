<!-- 通用图标基座：24×24、几何线性、currentColor；选中态加粗不填充 -->
<script setup lang="ts">
withDefaults(defineProps<{ size?: number; stroke?: number; filled?: boolean }>(), {
    size: 20,
    stroke: 1.6,
    filled: false
})
</script>

<template>
    <svg
        :width="size"
        :height="size"
        viewBox="0 0 24 24"
        :stroke-width="filled ? 2 : stroke"
        stroke-linecap="round"
        stroke-linejoin="round"
        fill="none"
        stroke="currentColor"
        aria-hidden="true"
        focusable="false"
    >
        <slot />
    </svg>
</template>