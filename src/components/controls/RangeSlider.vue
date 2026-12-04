<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { FloatControl, IntegerControl } from '../../types/chataigne'
import { toRgba } from '../../composables/useChataigneSocket'

const props = defineProps<{
  control: FloatControl | IntegerControl
  onSend: (address: string, value: unknown) => void
}>()

const isEditing = ref(false)
// Optimistic local value — moves instantly on drag, syncs from server when idle
const localValue = ref(props.control.value)
watch(() => props.control.value, (v) => { if (!isEditing.value) localValue.value = v })

const min = computed(() => props.control.minVal ?? 0)
const max = computed(() => props.control.maxVal ?? 1)
const isInteger = computed(() => props.control.type === 'integer-control')

const pct = computed(() => {
  const range = max.value - min.value
  if (range === 0) return 0
  return Math.max(0, Math.min(1, (localValue.value - min.value) / range)) * 100
})

const displayValue = computed(() => {
  if (isInteger.value) return String(Math.round(localValue.value))
  return localValue.value.toFixed(2)
})

const isHorizontal = computed(() => props.control.width >= props.control.height)

function valueFromPointer(el: HTMLElement, e: PointerEvent): number {
  const rect = el.getBoundingClientRect()
  const ratio = isHorizontal.value
    ? (e.clientX - rect.left) / rect.width
    : 1 - (e.clientY - rect.top) / rect.height
  const clamped = Math.max(0, Math.min(1, ratio))
  const raw = min.value + clamped * (max.value - min.value)
  return isInteger.value ? Math.round(raw) : raw
}

function onPointerDown(e: PointerEvent) {
  if (props.control.readOnly) return
  e.preventDefault()
  isEditing.value = true
  const target = e.currentTarget as HTMLElement
  target.setPointerCapture(e.pointerId)
  const val = valueFromPointer(target, e)
  localValue.value = val
  props.onSend(props.control.controlAddress, val)
}

function onPointerMove(e: PointerEvent) {
  if (!isEditing.value || props.control.readOnly) return
  e.preventDefault()
  const val = valueFromPointer(e.currentTarget as HTMLElement, e)
  localValue.value = val
  props.onSend(props.control.controlAddress, val)
}

function onPointerUp() {
  isEditing.value = false
}

const style = computed(() => ({
  ...(props.control.bgColor    && { '--track-bg':   toRgba(props.control.bgColor) }),
  ...(props.control.fgColor    && { '--track-fill': toRgba(props.control.fgColor) }),
  ...(props.control.textColor  && { '--label-color': toRgba(props.control.textColor) }),
}))
</script>

<template>
  <div
    class="slider"
    :class="{ 'is-vertical': !isHorizontal, 'is-readonly': control.readOnly }"
    :style="style"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <div class="track">
      <div
        class="fill"
        :style="isHorizontal ? { width: `${pct}%` } : { height: `${pct}%` }"
      />
      <div
        class="thumb"
        :style="isHorizontal
          ? { left: `${pct}%` }
          : { bottom: `${pct}%` }"
      />
    </div>

    <div v-if="control.showLabel || control.showValue" class="meta">
      <span v-if="control.showLabel" class="name">{{ control.label }}</span>
      <span v-if="control.showValue" class="value">{{ displayValue }}</span>
    </div>
  </div>
</template>

<style scoped>
.slider {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--space-1);
  width: 100%;
  height: 100%;
  padding: var(--space-2);
  cursor: ew-resize;
  touch-action: none;
}

.slider.is-vertical {
  cursor: ns-resize;
}

.slider.is-readonly {
  cursor: not-allowed;
  opacity: 0.4;
}

.track {
  position: relative;
  flex-shrink: 0;
  background: var(--track-bg, var(--color-track));
  height: 1px;
}

.is-vertical .track {
  width: 1px;
  height: 100%;
}

.fill {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  background: var(--track-fill, var(--color-fill));
  transition: width var(--duration-fast) linear, height var(--duration-fast) linear;
}

.is-vertical .fill {
  width: 100%;
  bottom: 0;
  top: auto;
}

.thumb {
  position: absolute;
  top: 50%;
  width: 9px;
  height: 9px;
  background: var(--track-fill, var(--color-thumb));
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.is-vertical .thumb {
  left: 50%;
  top: auto;
  transform: translate(-50%, 50%);
}

.meta {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--space-2);
  min-width: 0;
}

.name,
.value {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--label-color, var(--color-text));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.value {
  flex-shrink: 0;
  opacity: 0.6;
}
</style>
