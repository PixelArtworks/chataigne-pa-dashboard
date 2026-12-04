<script setup lang="ts">
import type { IFrameControl } from '../../types/chataigne'

defineProps<{
  control: IFrameControl
}>()
</script>

<template>
  <iframe
    v-if="control.url"
    class="iframe-container"
    :src="control.url"
    :title="control.label || control.name"
    referrerpolicy="no-referrer"
    allow="autoplay; fullscreen"
  />
  <div v-else class="iframe-empty">No URL configured</div>
</template>

<style scoped>
.iframe-container {
  width: 100%;
  height: 100%;
  border: none;
  background: var(--color-bg);
  display: block;
}

.iframe-empty {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--color-muted);
  border: var(--border);
}
</style>
