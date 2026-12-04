<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { BooleanControl } from '../../types/chataigne'
import { imageUrl, toRgba } from '../../composables/useChataigneSocket'

const props = defineProps<{
  control: BooleanControl
  onSend: (address: string, value: unknown) => void
}>()

// Local value — updates immediately on click, syncs from server when idle
const localValue = ref(props.control.value)
watch(() => props.control.value, (v) => { localValue.value = v })

let valueOnPress = false

// Pointer Events (not separate mouse + touch) so a tap fires EXACTLY once. Binding
// both @mousedown and @touchstart double-fires on touch panels: touchstart toggles,
// then the browser's synthesized compatibility mousedown toggles straight back — the
// button looks momentary. (preventDefault can't stop that on a .passive listener.)
function onPointerDown(e: PointerEvent) {
  if (props.control.readOnly) return
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  valueOnPress = !localValue.value
  localValue.value = valueOnPress
  props.onSend(props.control.controlAddress, valueOnPress)
}

function onPointerUp() {
  if (props.control.readOnly || !props.control.momentaryMode) return
  localValue.value = !valueOnPress
  props.onSend(props.control.controlAddress, !valueOnPress)
}

// Image logic — the key improvement over the original:
// customImage  = ON-state image (or the only image if no toggleImage)
// toggleImage  = OFF-state image
// Falls back to grayscale filter when only one image is provided.
const activeImageSrc = computed(() => {
  if (props.control.customImage) return imageUrl(props.control.customImage)
  return null
})

const inactiveImageSrc = computed(() => {
  if (props.control.toggleImage) return imageUrl(props.control.toggleImage)
  if (props.control.customImage) return imageUrl(props.control.customImage) // grayscale fallback
  return null
})

const hasImage = computed(() => !!activeImageSrc.value)

const currentImageSrc = computed(() =>
  localValue.value ? activeImageSrc.value : inactiveImageSrc.value
)

const needsGrayscale = computed(() =>
  !localValue.value && hasImage.value && !props.control.toggleImage
)

const fontSize = computed(() => {
  if (props.control.textSize) return `${props.control.textSize}px`
  const h = props.control.height
  if (h <= 25) return '10px'
  if (h <= 40) return '11px'
  if (h <= 60) return '13px'
  return '14px'
})

const style = computed(() => ({
  ...(props.control.bgColor && {
    '--btn-bg-off': toRgba(props.control.bgColor),
    '--btn-bg-on':  toRgba(props.control.bgColor),
  }),
  ...(props.control.textColor && { '--btn-text': toRgba(props.control.textColor) }),
  ...(props.control.borderColorEnabled && props.control.borderColor && {
    '--btn-border-color': toRgba(props.control.borderColor),
    '--btn-border-width': `${(props.control.borderWidth ?? 1) / 2}px`,
  }),
  fontSize: fontSize.value,
}))

const imageStyle = computed(() => {
  if (!currentImageSrc.value) return {}
  return {
    backgroundImage: `url(${currentImageSrc.value})`,
    backgroundSize: '100% 100%',
    backgroundRepeat: 'no-repeat',
    ...(needsGrayscale.value && { filter: 'grayscale(100%)' }),
  }
})
</script>

<template>
  <button
    class="toggle-btn"
    :class="{
      'is-on':      localValue,
      'has-image':  hasImage,
      'is-readonly': control.readOnly,
    }"
    :style="[style, imageStyle]"
    :disabled="control.readOnly"
    @pointerdown.prevent="onPointerDown"
    @pointerup.prevent="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <span v-if="control.showLabel && !hasImage" class="label">{{ control.label }}</span>
  </button>
</template>

<style scoped>
.toggle-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  border: var(--btn-border-width, var(--border-width)) solid var(--btn-border-color, var(--color-border));
  border-radius: var(--radius-sm);
  background-color: var(--btn-bg-off, var(--color-surface));
  color: var(--btn-text, var(--color-text));
  font-family: var(--font-body);
  text-transform: uppercase;
  letter-spacing: var(--tracking-button, 0.04em);
  line-height: 1;
  touch-action: none;      /* no tap-delay / double-tap-zoom on the panel */
  transition:
    background-color var(--duration-base) var(--easing),
    color var(--duration-base) var(--easing),
    filter var(--duration-fast) var(--easing);
  position: relative;
  overflow: hidden;
}

.toggle-btn.is-on {
  background-color: var(--btn-bg-on, var(--color-on));
  color: var(--color-on-text);
  border-color: var(--btn-border-color, var(--color-on));
}

.toggle-btn.has-image {
  border: none;
  background-color: transparent;
}

.toggle-btn.has-image.is-on {
  filter: none;
}

/* Full-width active bar at bottom for non-image toggles */
.toggle-btn:not(.has-image)::after {
  content: '';
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 2px;
  background: var(--color-on);
  transform: scaleX(0);
  transform-origin: left;
  transition: transform var(--duration-base) var(--easing);
}

.toggle-btn.is-on:not(.has-image)::after {
  transform: scaleX(1);
}

.label {
  pointer-events: none;
}
</style>
