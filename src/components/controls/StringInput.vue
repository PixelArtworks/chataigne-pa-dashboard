<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import type { StringControl } from '../../types/chataigne'
import { toRgba } from '../../composables/useChataigneSocket'

const props = defineProps<{
  control: StringControl
  onSend: (address: string, value: unknown) => void
}>()

// Local copy — only commits on blur or Enter
const local = ref(props.control.value)
watch(() => props.control.value, (v) => { local.value = v })

function commit() {
  if (local.value === props.control.value) return
  props.onSend(props.control.controlAddress, local.value)
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
  if (e.key === 'Escape') { local.value = props.control.value; (e.target as HTMLInputElement).blur() }
}

const fontSize = computed(() => {
  if (props.control.textSize) return `${props.control.textSize}px`
  const h = props.control.height
  if (h <= 30) return '11px'
  if (h <= 45) return '13px'
  return '14px'
})

const style = computed(() => {
  const s: Record<string, string> = { fontSize: fontSize.value }
  if (props.control.bgColor)   s['--str-bg']     = toRgba(props.control.bgColor)
  if (props.control.textColor) s['--str-text']   = toRgba(props.control.textColor)
  if (props.control.borderColorEnabled && props.control.borderColor) {
    s['--str-border']       = toRgba(props.control.borderColor)
    s['--str-border-width'] = `${(props.control.borderWidth ?? 1) / 2}px`
  }
  return s
})
</script>

<template>
  <input
    class="string-input"
    type="text"
    :value="local"
    :placeholder="control.label"
    :readonly="control.readOnly"
    :style="style"
    @input="local = ($event.target as HTMLInputElement).value"
    @blur="commit"
    @keydown="onKey"
  />
</template>

<style scoped>
.string-input {
  width: 100%;
  height: 100%;
  padding: 0 var(--space-3);
  font-family: var(--font-body);
  letter-spacing: 0.01em;
  color: var(--str-text, var(--color-text));
  background: var(--str-bg, var(--color-surface));
  border: var(--str-border-width, var(--border-width)) solid var(--str-border, var(--color-border));
  border-radius: var(--radius-sm);
  outline: none;
  transition: border-color var(--duration-base) var(--easing);
}
.string-input::placeholder { color: var(--color-muted); text-transform: uppercase; letter-spacing: 0.04em; font-size: 0.9em; }
.string-input:hover:not([readonly])  { border-color: var(--color-muted); }
.string-input:focus { border-color: var(--color-text); }
.string-input[readonly] { opacity: 0.6; cursor: not-allowed; }
</style>
