<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { TriggerControl } from '../../types/chataigne'
import { imageUrl, toRgba } from '../../composables/useChataigneSocket'
import { IS_BAT, classifyRole } from '../../composables/brand'

const props = defineProps<{
  control: TriggerControl
  onSend: (address: string, value: unknown) => void
}>()

const localTriggered = ref(false)
let clearTimer: ReturnType<typeof setTimeout> | null = null

function flash() {
  if (clearTimer) clearTimeout(clearTimer)
  localTriggered.value = true
  clearTimer = setTimeout(() => { localTriggered.value = false }, 200)
}

function press(e: PointerEvent) {
  e.preventDefault()
  if (props.control.readOnly) return
  flash()
  props.onSend(props.control.controlAddress, true)
}

// Remote trigger (e.g. Chataigne script) also causes a local flash
watch(() => props.control.triggered, (v) => { if (v) flash() })

const hasImage = computed(() => !!props.control.customImage)

// Cache-buster for image buttons (e.g. Broadcast Studio "Logo Preview"):
// on a logo change Chataigne sends a customImage uiFeedback and swaps the file
// behind the SAME /fileData URL — the socket bumps control.imageVersion, which
// we fold into the URL so the browser refetches instead of showing the stale
// cached image.
const imgBust = computed(() => props.control.imageVersion ?? 0)

// BAT theme: re-map the operator's ad-hoc bg colour to a semantic role.
// (Static headings are real comment items in the noisette, not buttons.)
const role = computed(() => (IS_BAT ? classifyRole(props.control.bgColor) : undefined))

const fontSize = computed(() => {
  if (props.control.textSize) return `${props.control.textSize}px`
  const h = props.control.height
  if (h <= 25) return '10px'
  if (h <= 40) return '11px'
  if (h <= 60) return '13px'
  return '14px'
})

const style = computed(() => ({
  ...(props.control.bgColor   && { '--btn-bg':   toRgba(props.control.bgColor) }),
  ...(props.control.textColor && { '--btn-text': toRgba(props.control.textColor) }),
  ...(props.control.borderColorEnabled && props.control.borderColor && {
    '--btn-border-color': toRgba(props.control.borderColor),
    '--btn-border-width': `${(props.control.borderWidth ?? 1) / 2}px`,
  }),
  fontSize: fontSize.value,
}))

const imageStyle = computed(() => {
  if (!hasImage.value) return {}
  return {
    backgroundImage: `url(${imageUrl(props.control.customImage!)}&_b=${imgBust.value})`,
    backgroundSize: '100% 100%',
    backgroundRepeat: 'no-repeat',
    ...(!localTriggered.value && { filter: 'grayscale(100%)' }),
  }
})
</script>

<template>
  <button
    class="trigger-btn"
    :class="{ 'is-triggered': localTriggered, 'has-image': hasImage, 'is-readonly': control.readOnly }"
    :data-role="role"
    :style="[style, imageStyle]"
    :disabled="control.readOnly"
    @pointerdown.prevent="press"
  >
    <span v-if="control.showLabel && !hasImage" class="label">{{ control.label }}</span>
  </button>
</template>

<style scoped>
.trigger-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  border: var(--btn-border-width, var(--border-width)) solid var(--btn-border-color, var(--color-border));
  border-radius: var(--radius-sm);
  background-color: var(--btn-bg, var(--color-surface));
  color: var(--btn-text, var(--color-text));
  font-family: var(--font-body);
  text-transform: uppercase;
  letter-spacing: var(--tracking-button, 0.04em);
  line-height: 1;
  touch-action: none;
  transition:
    background-color var(--duration-fast) var(--easing),
    color var(--duration-fast) var(--easing);
}

.trigger-btn.is-triggered {
  background-color: var(--btn-text, var(--color-text));
  color: var(--btn-bg, var(--color-surface));
}

.trigger-btn.has-image {
  border: none;
  background-color: transparent;
}

.trigger-btn.has-image.is-triggered {
  background-color: transparent;
  filter: brightness(1.4);
}

.label {
  pointer-events: none;
}
</style>
