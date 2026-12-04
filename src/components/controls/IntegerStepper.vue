<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { IntegerControl } from '../../types/chataigne'
import { toRgba } from '../../composables/useChataigneSocket'
import { IS_BAT } from '../../composables/brand'

const isBat = IS_BAT

const props = defineProps<{
  control: IntegerControl
  onSend: (address: string, value: unknown) => void
}>()

// Local mirror — paint immediately on click, sync from feedback otherwise
const localValue = ref(props.control.value)
watch(() => props.control.value, (v) => { localValue.value = v })

const minVal = computed(() => props.control.minVal ?? -Infinity)
const maxVal = computed(() => props.control.maxVal ??  Infinity)

function step(delta: number) {
  if (props.control.readOnly) return
  const next = Math.max(minVal.value, Math.min(maxVal.value, Math.round(localValue.value) + delta))
  if (next === localValue.value) return
  localValue.value = next
  props.onSend(props.control.controlAddress, next)
}

const style = computed(() => {
  const s: Record<string, string> = {}
  if (props.control.bgColor)     s['--num-bg']     = toRgba(props.control.bgColor)
  if (props.control.textColor)   s['--num-text']   = toRgba(props.control.textColor)
  if (props.control.borderColorEnabled && props.control.borderColor) {
    s['--num-border']       = toRgba(props.control.borderColor)
    s['--num-border-width'] = `${(props.control.borderWidth ?? 1) / 2}px`
  }
  return s
})

const atMin = computed(() => localValue.value <= minVal.value)
const atMax = computed(() => localValue.value >= maxVal.value)
</script>

<template>
  <!-- BAT: horizontal [ − ] value [ + ] — big touch targets, big value -->
  <div v-if="isBat" class="int-step bat-h" :class="{ 'is-readonly': control.readOnly }">
    <button
      type="button" class="side" aria-label="Decrement"
      :disabled="control.readOnly || atMin" @click="step(-1)"
    >−</button>
    <div class="mid">
      <span v-if="control.showLabel !== false" class="label">{{ control.label }}</span>
      <span v-if="control.showValue !== false" class="value">{{ Math.round(localValue) }}</span>
    </div>
    <button
      type="button" class="side" aria-label="Increment"
      :disabled="control.readOnly || atMax" @click="step(+1)"
    >+</button>
  </div>

  <div v-else class="int-step" :class="{ 'is-readonly': control.readOnly }" :style="style">
    <div class="main">
      <span v-if="control.showLabel !== false" class="label">{{ control.label }}</span>
      <span v-if="control.showValue !== false" class="value">{{ Math.round(localValue) }}</span>
    </div>

    <div class="arrows">
      <button
        type="button"
        class="arrow-btn"
        :disabled="control.readOnly || atMax"
        aria-label="Increment"
        @click="step(+1)"
      ><span class="chev">▲</span></button>

      <button
        type="button"
        class="arrow-btn"
        :disabled="control.readOnly || atMin"
        aria-label="Decrement"
        @click="step(-1)"
      ><span class="chev">▼</span></button>
    </div>
  </div>
</template>

<style scoped>
.int-step {
  display: flex;
  align-items: stretch;
  width: 100%;
  height: 100%;
  background: var(--num-bg, transparent);
  border: var(--num-border-width, var(--border-width)) solid var(--num-border, var(--color-border));
  border-radius: var(--radius-sm);
  color: var(--num-text, var(--color-text));
  overflow: hidden;
}

.main {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 0 var(--space-3);
  min-width: 0;       /* allow flex children to truncate */
}

.label {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.10em;
  text-transform: uppercase;
  color: var(--color-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.value {
  font-family: var(--font-mono);
  font-size: 14px;
  font-weight: 500;
  letter-spacing: 0.04em;
  color: var(--num-text, var(--color-text));
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* Stepper arrows — vertical stack of half-height buttons on the right */
.arrows {
  display: flex;
  flex-direction: column;
  width: 28px;
  flex-shrink: 0;
  border-left: var(--border-width) solid var(--color-border);
}

.arrow-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  color: var(--color-muted);
  cursor: pointer;
  padding: 0;
  transition: background var(--duration-fast) var(--easing),
              color      var(--duration-fast) var(--easing);
}
.arrow-btn + .arrow-btn { border-top: var(--border-width) solid var(--color-border); }

.arrow-btn:hover:not(:disabled) {
  background: var(--color-on);
  color: var(--color-on-text);
}
.arrow-btn:active:not(:disabled) {
  background: var(--color-text);
  color: var(--color-bg);
}
.arrow-btn:disabled { opacity: 0.3; cursor: not-allowed; }

.chev {
  font-size: 8px;
  line-height: 1;
  pointer-events: none;
}

.is-readonly { opacity: 0.6; }

/* ── BAT horizontal stepper ──────────────────────────────────────────────── */
.bat-h {
  display: flex;
  align-items: stretch;
  width: 100%;
  height: 100%;
  background: var(--color-surface);
  border: var(--border-width) solid var(--color-border);
  border-radius: var(--radius-sm);
  color: var(--color-text);
  overflow: hidden;
}
.bat-h .side {
  flex: 0 0 clamp(56px, 6vw, 150px);
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  color: var(--color-text);
  cursor: pointer;
  font-size: clamp(32px, 3.4vw, 92px);
  font-weight: 400;
  line-height: 1;
  transition: background var(--duration-fast) var(--easing),
              color var(--duration-fast) var(--easing);
}
.bat-h .side:first-child { border-right: var(--border-width) solid var(--color-border); }
.bat-h .side:last-child  { border-left:  var(--border-width) solid var(--color-border); }
.bat-h .side:hover:not(:disabled)  { background: var(--color-on); color: var(--color-on-text); }
.bat-h .side:active:not(:disabled) { background: var(--color-text); color: var(--color-bg); }
.bat-h .side:disabled { opacity: 0.3; cursor: not-allowed; }
.bat-h .mid {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.15em;
  padding: 0 clamp(6px, 0.6vw, 16px);
}
.bat-h .label {
  font-size: clamp(12px, 1.02vw, 28px);
  font-weight: 500;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-muted);
  text-align: center;
  line-height: 1.1;
}
.bat-h .value {
  font-size: clamp(22px, 2.1vw, 58px);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
</style>
