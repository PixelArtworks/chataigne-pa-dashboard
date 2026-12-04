<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue'
import type { Point2DControl } from '../../types/chataigne'
import { toRgba } from '../../composables/useChataigneSocket'

const props = defineProps<{
  control: Point2DControl
  onSend: (address: string, value: unknown) => void
}>()

// Local copy — drives the visual immediately on drag, throttled-emit upstream
const localValue = ref<[number, number]>([...props.control.value])
watch(() => props.control.value, (v) => { if (!dragging.value) localValue.value = [...v] })

const padEl = ref<HTMLElement | null>(null)
const dragging = ref(false)

// ── Bounds (default to 0..1 if Chataigne didn't expose them) ─────────────────
const minX = computed(() => props.control.minVal?.[0] ?? 0)
const maxX = computed(() => props.control.maxVal?.[0] ?? 1)
const minY = computed(() => props.control.minVal?.[1] ?? 0)
const maxY = computed(() => props.control.maxVal?.[1] ?? 1)

const rangeX = computed(() => Math.max(1e-9, maxX.value - minX.value))
const rangeY = computed(() => Math.max(1e-9, maxY.value - minY.value))

// ── Handle position as a percentage of the pad (0..100) ──────────────────────
// Y is flipped: visually, +Y is up; we render with top=0 so we invert.
const handleLeftPct = computed(() =>
  ((localValue.value[0] - minX.value) / rangeX.value) * 100,
)
const handleTopPct = computed(() =>
  (1 - (localValue.value[1] - minY.value) / rangeY.value) * 100,
)

// ── Emit (rate-limited via rAF) ──────────────────────────────────────────────
let pendingEmit: number | null = null
function scheduleEmit() {
  if (pendingEmit != null) return
  pendingEmit = requestAnimationFrame(() => {
    pendingEmit = null
    props.onSend(props.control.controlAddress, [...localValue.value])
  })
}

// ── Drag handlers ────────────────────────────────────────────────────────────
function clamp(n: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, n)) }

function updateFromEvent(clientX: number, clientY: number) {
  const el = padEl.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const px = clamp((clientX - rect.left) / rect.width,  0, 1)
  const py = clamp((clientY - rect.top)  / rect.height, 0, 1)
  const x = minX.value + px * rangeX.value
  const y = minY.value + (1 - py) * rangeY.value          // invert Y
  localValue.value = [x, y]
  scheduleEmit()
}

function onPointerDown(e: PointerEvent) {
  if (props.control.readOnly) return
  e.preventDefault()
  const el = padEl.value
  if (!el) return
  el.setPointerCapture(e.pointerId)
  dragging.value = true
  updateFromEvent(e.clientX, e.clientY)
}

function onPointerMove(e: PointerEvent) {
  if (!dragging.value) return
  updateFromEvent(e.clientX, e.clientY)
}

function onPointerUp(e: PointerEvent) {
  if (!dragging.value) return
  dragging.value = false
  padEl.value?.releasePointerCapture(e.pointerId)
}

onUnmounted(() => { if (pendingEmit) cancelAnimationFrame(pendingEmit) })

// ── Style overrides from Chataigne colour params ─────────────────────────────
const padStyle = computed(() => {
  const s: Record<string, string> = {}
  if (props.control.bgColor)     s['--pad-bg']      = toRgba(props.control.bgColor)
  if (props.control.fgColor)     s['--pad-handle']  = toRgba(props.control.fgColor)
  if (props.control.borderColorEnabled && props.control.borderColor) {
    s['--pad-border']       = toRgba(props.control.borderColor)
    s['--pad-border-width'] = `${(props.control.borderWidth ?? 1) / 2}px`
  }
  return s
})

// Compact value readout (3 decimals, trimmed)
function fmt(n: number) {
  return n.toFixed(3).replace(/\.?0+$/, '')
}
</script>

<template>
  <div
    ref="padEl"
    class="xy-pad"
    :class="{ 'is-readonly': control.readOnly, 'is-dragging': dragging }"
    :style="padStyle"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <!-- Reference grid -->
    <div class="grid-h" />
    <div class="grid-v" />

    <!-- Crosshair following the handle -->
    <div class="cross-h" :style="{ top:  handleTopPct  + '%' }" />
    <div class="cross-v" :style="{ left: handleLeftPct + '%' }" />

    <!-- Handle dot -->
    <div
      class="handle"
      :style="{ left: handleLeftPct + '%', top: handleTopPct + '%' }"
    />

    <!-- Live X/Y readout (lower-left, mono caps) -->
    <div v-if="control.showValue !== false" class="readout">
      <span class="label">X</span><span class="num">{{ fmt(localValue[0]) }}</span>
      <span class="sep">/</span>
      <span class="label">Y</span><span class="num">{{ fmt(localValue[1]) }}</span>
    </div>
  </div>
</template>

<style scoped>
.xy-pad {
  position: relative;
  width: 100%;
  height: 100%;
  background: var(--pad-bg, var(--color-surface));
  border: var(--pad-border-width, var(--border-width)) solid var(--pad-border, var(--color-border));
  border-radius: var(--radius-sm);
  cursor: crosshair;
  overflow: hidden;
  touch-action: none;
  user-select: none;
  transition: border-color var(--duration-base) var(--easing);
}
.xy-pad:hover:not(.is-readonly) { border-color: var(--color-muted); }
.xy-pad.is-readonly { cursor: not-allowed; opacity: 0.7; }

/* Subtle reference grid through the centre */
.grid-h, .grid-v {
  position: absolute;
  background: rgba(234, 234, 224, 0.08);
  pointer-events: none;
}
.grid-h { left: 0; right: 0; top: 50%; height: 1px; }
.grid-v { top: 0; bottom: 0; left: 50%; width: 1px; }

/* Crosshair on the active handle (brighter than grid) */
.cross-h, .cross-v {
  position: absolute;
  background: rgba(234, 234, 224, 0.25);
  pointer-events: none;
  transition: opacity var(--duration-fast);
}
.cross-h { left: 0; right: 0;  height: 1px; transform: translateY(-0.5px); }
.cross-v { top:  0; bottom: 0; width:  1px; transform: translateX(-0.5px); }
.is-dragging .cross-h, .is-dragging .cross-v { background: rgba(234, 234, 224, 0.5); }

/* The handle itself — PA white dot with a soft ring */
.handle {
  position: absolute;
  width: 14px;
  height: 14px;
  margin-left: -7px;
  margin-top:  -7px;
  border-radius: 50%;
  background: var(--pad-handle, var(--color-on));
  box-shadow: 0 0 0 1px rgba(7, 7, 7, 0.6),
              0 0 12px rgba(234, 234, 224, 0.2);
  pointer-events: none;
  transition: transform var(--duration-fast) var(--easing);
}
.is-dragging .handle {
  transform: scale(1.25);
  box-shadow: 0 0 0 1px rgba(7, 7, 7, 0.8),
              0 0 18px rgba(234, 234, 224, 0.4);
}

/* Value readout */
.readout {
  position: absolute;
  left: 8px; bottom: 8px;
  display: flex;
  align-items: baseline;
  gap: 4px;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-muted);
  pointer-events: none;
}
.readout .label { color: var(--color-muted); }
.readout .num   { color: var(--color-text); min-width: 2.5em; }
.readout .sep   { opacity: 0.5; padding: 0 2px; }
</style>
