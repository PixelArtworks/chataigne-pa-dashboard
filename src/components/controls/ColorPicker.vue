<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { ColorControl, ChataigneColor } from '../../types/chataigne'
import { toRgba } from '../../composables/useChataigneSocket'

const props = defineProps<{
  control: ColorControl
  onSend: (address: string, value: unknown) => void
}>()

// Local mirror so the swatch updates immediately on user input —
// otherwise we'd wait for Chataigne's echo and the swatch flickers / lags.
const localValue = ref<ChataigneColor>([...props.control.value])
watch(() => props.control.value, (v) => { localValue.value = [...v] })

function clamp01(n: number) { return Math.max(0, Math.min(1, n)) }
function pad2(s: string)    { return s.length === 1 ? '0' + s : s }

const hex = computed(() => {
  const [r, g, b] = localValue.value
  return '#'
    + pad2(Math.round(clamp01(r) * 255).toString(16))
    + pad2(Math.round(clamp01(g) * 255).toString(16))
    + pad2(Math.round(clamp01(b) * 255).toString(16))
})

const rgba = computed(() => toRgba(localValue.value))

const isLight = computed(() => {
  const [r, g, b] = localValue.value
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 0.55
})

function onHexChange(e: Event) {
  if (props.control.readOnly) return
  const value = (e.target as HTMLInputElement).value         // "#rrggbb"
  const r = parseInt(value.slice(1, 3), 16) / 255
  const g = parseInt(value.slice(3, 5), 16) / 255
  const b = parseInt(value.slice(5, 7), 16) / 255
  const a = localValue.value[3] ?? 1
  // Optimistic update — paint the new colour now, broadcast in parallel
  localValue.value = [r, g, b, a]
  props.onSend(props.control.controlAddress, [r, g, b, a])
}
</script>

<template>
  <label class="color-wrap" :class="{ 'is-readonly': control.readOnly, 'is-light': isLight }">
    <span class="swatch" :style="{ background: rgba }">
      <span class="hex">{{ hex.toUpperCase() }}</span>
    </span>
    <input
      class="native-picker"
      type="color"
      :value="hex"
      :disabled="control.readOnly"
      @input="onHexChange"
    />
  </label>
</template>

<style scoped>
.color-wrap {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  cursor: pointer;
  border: var(--border-width) solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  overflow: hidden;
  transition: border-color var(--duration-base) var(--easing);
}
.color-wrap:hover:not(.is-readonly) { border-color: var(--color-muted); }
.color-wrap.is-readonly { cursor: not-allowed; opacity: 0.6; }

/* The visible swatch */
.swatch {
  position: absolute;
  inset: 6px;                  /* internal padding so the brand border stays visible */
  display: flex;
  align-items: flex-end;
  justify-content: flex-start;
  padding: 6px 8px;
}

/* Hex code overlay — flipped to dark on bright swatches for legibility */
.hex {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.10em;
  color: var(--color-text);
  text-shadow: 0 0 4px rgba(0,0,0,0.6);
  pointer-events: none;
}
.color-wrap.is-light .hex {
  color: #070707;
  text-shadow: 0 0 4px rgba(255,255,255,0.6);
}

/* Native input is invisible but covers the whole control so the OS picker
   opens when the user clicks anywhere on the swatch. */
.native-picker {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  border: none;
  background: transparent;
  cursor: inherit;
  padding: 0;
}
.native-picker:disabled { cursor: not-allowed; }
</style>
