<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { EnumControl } from '../../types/chataigne'
import { toRgba } from '../../composables/useChataigneSocket'

const props = defineProps<{
  control: EnumControl
  onSend: (address: string, value: unknown) => void
}>()

// Local value — updates immediately on click, syncs from server when feedback arrives
const localValue = ref(props.control.value)
watch(() => props.control.value, (v) => { localValue.value = v })

const optionKeys = computed(() => Object.keys(props.control.options))

function select(key: string) {
  if (props.control.readOnly) return
  if (key === localValue.value) return
  localValue.value = key
  props.onSend(props.control.controlAddress, key)
}

const fontSize = computed(() => {
  if (props.control.textSize) return `${props.control.textSize}px`
  // Pick by overall item height for bar styles, or fixed for dropdown
  if (props.control.enumStyle === 'dropdown') return '12px'
  const h = props.control.height
  if (h <= 30) return '10px'
  if (h <= 45) return '11px'
  return '12px'
})

const style = computed(() => {
  const s: Record<string, string> = { fontSize: fontSize.value }
  if (props.control.bgColor)   s['--enum-bg']     = toRgba(props.control.bgColor)
  if (props.control.textColor) s['--enum-text']   = toRgba(props.control.textColor)
  if (props.control.borderColorEnabled && props.control.borderColor) {
    s['--enum-border']       = toRgba(props.control.borderColor)
    s['--enum-border-width'] = `${(props.control.borderWidth ?? 1) / 2}px`
  }
  return s
})
</script>

<template>
  <!-- Dropdown style ───────────────────────────────────────────────────────── -->
  <select
    v-if="control.enumStyle === 'dropdown'"
    class="enum-dropdown"
    :class="{ 'is-readonly': control.readOnly }"
    :disabled="control.readOnly"
    :value="localValue"
    :style="style"
    @change="select(($event.target as HTMLSelectElement).value)"
  >
    <option
      v-if="!optionKeys.includes(localValue)"
      :value="localValue"
      disabled
    >{{ localValue || '—' }}</option>
    <option v-for="key in optionKeys" :key="key" :value="key">{{ key }}</option>
  </select>

  <!-- Horizontal / Vertical bar styles ───────────────────────────────────── -->
  <div
    v-else
    class="enum-bar"
    :class="[`enum-${control.enumStyle}`, { 'is-readonly': control.readOnly }]"
    :style="style"
  >
    <button
      v-for="key in optionKeys"
      :key="key"
      type="button"
      class="enum-btn"
      :class="{ 'is-active': key === localValue }"
      :disabled="control.readOnly"
      @click="select(key)"
    >{{ key }}</button>
  </div>
</template>

<style scoped>
/* ── Dropdown ───────────────────────────────────────────────────────────── */
.enum-dropdown {
  width: 100%;
  height: 100%;
  padding: 0 24px 0 var(--space-3);
  font-family: var(--font-body);
  letter-spacing: var(--tracking-button, 0.04em);
  text-transform: uppercase;
  color: var(--enum-text, var(--color-text));
  background-color: var(--enum-bg, var(--color-surface));
  border: var(--enum-border-width, var(--border-width)) solid var(--enum-border, var(--color-border));
  border-radius: var(--radius-sm);
  appearance: none;
  -webkit-appearance: none;
  cursor: pointer;
  /* Custom chevron */
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'><path fill='none' stroke='%23eaeae0' stroke-width='1' d='M2 4l4 4 4-4'/></svg>");
  background-repeat: no-repeat;
  background-position: right 8px center;
  transition: background-color var(--duration-base) var(--easing),
              border-color var(--duration-base) var(--easing);
}
.enum-dropdown:hover:not(.is-readonly) {
  border-color: var(--color-muted, #666);
}
.enum-dropdown:focus { outline: none; border-color: var(--color-text); }
.enum-dropdown.is-readonly { cursor: not-allowed; opacity: 0.6; }

/* The actual <option> dropdown panel — browser-rendered, but we can hint */
.enum-dropdown option {
  background: var(--color-surface);
  color: var(--color-text);
  text-transform: none;
  letter-spacing: normal;
}

/* ── Bar styles ────────────────────────────────────────────────────────── */
.enum-bar {
  width: 100%;
  height: 100%;
  display: flex;
  background-color: var(--enum-bg, transparent);
  border: var(--enum-border-width, var(--border-width)) solid var(--enum-border, var(--color-border));
  border-radius: var(--radius-sm);
  overflow: hidden;
}
.enum-horizontal { flex-direction: row; }
.enum-vertical   { flex-direction: column; }

.enum-btn {
  flex: 1;
  min-width: 0;        /* let text truncate inside flex children */
  padding: 0 var(--space-3);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-body);
  font-size: inherit;
  letter-spacing: var(--tracking-button, 0.04em);
  text-transform: uppercase;
  color: var(--color-muted);
  background: transparent;
  border: none;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: color var(--duration-base) var(--easing),
              background var(--duration-base) var(--easing);
}

/* Separators between buttons — different per orientation */
.enum-horizontal .enum-btn + .enum-btn {
  border-left: var(--border-width) solid var(--color-border);
}
.enum-vertical .enum-btn + .enum-btn {
  border-top: var(--border-width) solid var(--color-border);
}

.enum-btn:hover:not(:disabled) { color: var(--color-text); }

.enum-btn.is-active {
  color: var(--color-on-text);
  background: var(--enum-text, var(--color-on));
}

.enum-bar.is-readonly .enum-btn { cursor: not-allowed; opacity: 0.6; }
</style>
