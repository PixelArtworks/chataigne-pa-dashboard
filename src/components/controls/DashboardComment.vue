<script setup lang="ts">
import { computed } from 'vue'
import type { CommentControl } from '../../types/chataigne'
import { toRgba } from '../../composables/useChataigneSocket'

const props = defineProps<{ control: CommentControl }>()

const style = computed(() => ({
  fontSize: `${props.control.fontSize}px`,
  color: toRgba(props.control.color),
  ...(props.control.backgroundAlpha > 0 && {
    backgroundColor: `rgba(0,0,0,${props.control.backgroundAlpha})`,
  }),
}))
</script>

<template>
  <div class="comment" :style="style">{{ control.text }}</div>
</template>

<style scoped>
.comment {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  font-family: var(--font-mono);
  white-space: pre-wrap;
  pointer-events: none;
  line-height: 1.2;
  padding: 2px 4px;
  box-sizing: border-box;
}
</style>
