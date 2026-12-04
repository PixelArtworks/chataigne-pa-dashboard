<script setup lang="ts">
import { computed } from 'vue'
import type { FloatControl, IntegerControl } from '../../types/chataigne'
import { toRgba } from '../../composables/useChataigneSocket'

const props = defineProps<{
  control: FloatControl | IntegerControl
}>()

/** Format a float to up to 3 decimals, trimming trailing zeros. Integers are
    cast straight to a string. */
const formatted = computed(() => {
  const v = props.control.value
  if (props.control.type === 'integer-control') return String(Math.round(v))
  if (Number.isInteger(v)) return String(v)
  return v.toFixed(3).replace(/\.?0+$/, '')
})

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
</script>

<template>
  <div class="num-label" :style="style">
    <span v-if="control.showLabel !== false" class="label">{{ control.label }}</span>
    <span v-if="control.showValue !== false" class="value">{{ formatted }}</span>
  </div>
</template>

<style scoped>
.num-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  width: 100%;
  height: 100%;
  padding: 0 var(--space-3);
  background: var(--num-bg, transparent);
  border: var(--num-border-width, var(--border-width)) solid var(--num-border, var(--color-border));
  border-radius: var(--radius-sm);
  color: var(--num-text, var(--color-text));
  overflow: hidden;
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
  flex-shrink: 0;
}
</style>
