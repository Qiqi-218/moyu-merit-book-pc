<!-- 品牌标识：金色鲤鱼与涟漪（位图裁切，小尺寸可辨） -->
<script setup lang="ts">
import brandMark from '@/assets/brand-mark.png'

withDefaults(defineProps<{ size?: number }>(), { size: 32 })
</script>

<template>
    <img
        :src="brandMark"
        :width="size"
        :height="size"
        alt="摸鱼功德簿"
        class="brand-mark"
        :style="{ borderRadius: `${size * 0.22}px` }"
    />
</template>

<style scoped>
.brand-mark {
    display: inline-block;
    object-fit: cover;
    image-rendering: auto;
    vertical-align: middle;
}
</style>