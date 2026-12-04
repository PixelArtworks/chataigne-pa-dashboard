<script setup lang="ts">
// Read-only STATUS indicator — a filled coloured tile, not an editable control.
// Routing (DashboardCanvas) sends these here:
//   • Boolean with a colorMap  → "Color Rectangle": fill with the operator's
//        on/off colour (colorMap[1]/[0]); tappable to toggle when editable.
//   • Color that's a readout   → fill with its own colour (e.g. an ipStatus
//        up/down colour from a /states/ output).
//   • Boolean, readOnly, bare  → a green (true) / red (false) LED.
// A meaningful operator label (real customText) is centred on the tile.
import { computed, ref, watch } from 'vue'
import type { BooleanControl, ColorControl } from '../../types/chataigne'
import { toRgba } from '../../composables/useChataigneSocket'

const props = defineProps<{
  control: BooleanControl | ColorControl
  onSend?: (address: string, value: unknown) => void
}>()

const isBool = computed(() => props.control.type === 'boolean-control')
const colorMap = computed(() => (isBool.value ? (props.control as BooleanControl).colorMap : undefined))

// Optimistic local value so an interactive rectangle flips instantly on tap.
const localValue = ref(isBool.value ? (props.control as BooleanControl).value : false)
watch(() => (props.control as BooleanControl).value, (v) => { if (isBool.value) localValue.value = v })
const boolVal = computed(() => (isBool.value ? localValue.value : false))

const interactive = computed(() => isBool.value && !props.control.readOnly && !!props.onSend)

function rgba255(c?: [number, number, number, number]): string {
  const [r, g, b, a] = c ?? [0, 0, 0, 255]
  return `rgba(${r}, ${g}, ${b}, ${(a ?? 255) / 255})`
}

const fill = computed(() => {
  if (props.control.type === 'color-control') return toRgba(props.control.value)
  if (colorMap.value) return rgba255(colorMap.value[boolVal.value ? '1' : '0'])
  return boolVal.value ? 'rgb(53, 194, 106)' : 'rgb(226, 73, 74)' // default green/red LED
})

// A bare readOnly boolean (no colorMap) is an LED (green/red + glow); everything
// else — a colorMap rectangle or a status Colour — is a flat filled rectangle.
const isLed = computed(() => isBool.value && !colorMap.value)

// Only show a label the operator actually set (skip blanks and auto "#N" labels).
const label = computed(() => props.control.label ?? '')
const showText = computed(() =>
  props.control.showLabel !== false &&
  !!label.value.trim() &&
  !/^#\d+$/.test(label.value.trim()),
)
const fontSize = computed(() => (props.control.textSize ? `${props.control.textSize}px` : '30px'))

// Expose the item's own Chataigne colours (Background = off, Foreground = on)
// as CSS custom properties. The default LED look is unchanged — a theme that
// wants the operator's colours reads --item-bg / --item-fg instead of --fill.
const itemStyle = computed(() => {
  const s: Record<string, string> = { '--fill': fill.value }
  if (props.control.bgColor) s['--item-bg'] = toRgba(props.control.bgColor)
  if (props.control.fgColor) s['--item-fg'] = toRgba(props.control.fgColor)
  return s
})

function toggle() {
  if (!interactive.value) return
  localValue.value = !localValue.value
  props.onSend!(props.control.controlAddress, localValue.value)
}
</script>

<template>
  <div
    class="status-light"
    :class="{ led: isLed, interactive, 'is-on': boolVal, 'is-off': isBool && !boolVal }"
    :style="itemStyle"
    :title="control.label"
    @pointerdown.prevent="toggle"
  >
    <span v-if="showText" class="label" :style="{ fontSize }">{{ control.label }}</span>
  </div>
</template>

<style scoped>
.status-light {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  background: var(--fill);
  border: var(--border-width) solid rgba(255, 255, 255, 0.22);
  border-radius: var(--radius-sm);
  overflow: hidden;
}
/* Bare boolean indicator gets a soft glow so it reads as a "light". */
.status-light.led { box-shadow: 0 0 10px var(--fill); }
.status-light.interactive { cursor: pointer; touch-action: none; }

.label {
  font-family: var(--font-body);
  font-weight: 600;
  color: #ffffff;
  text-align: center;
  line-height: 1.15;
  padding: 0 10px;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.6);
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
</style>
