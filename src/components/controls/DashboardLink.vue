<script setup lang="ts">
import { computed } from 'vue'
import type { LinkControl } from '../../types/chataigne'
import { toRgba } from '../../composables/useChataigneSocket'
import { IS_BAT, classifyRole } from '../../composables/brand'

const props = defineProps<{
  control: LinkControl
  /** Called with the raw target string (e.g. "/portal") on click. */
  onNavigate: (target: string) => void
}>()

// BAT theme: nav links only ever pick up the destructive role (a red "NO"/exit
// → magenta); other decorative colours normalise to the neutral surface so
// category tiles read as one coherent set. (Heading labels are comment items.)
const role = computed(() => {
  if (!IS_BAT) return undefined
  return classifyRole(props.control.bgColor) === 'danger' ? 'danger' : 'neutral'
})

function press(e: Event) {
  e.preventDefault()
  if (props.control.readOnly) return
  props.onNavigate(props.control.dashboardTarget)
}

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
</script>

<template>
  <button
    class="link-btn"
    :class="{ 'is-readonly': control.readOnly }"
    :data-role="role"
    :style="style"
    :disabled="control.readOnly"
    @click="press"
  >
    <span v-if="control.showLabel !== false" class="label">{{ control.label }}</span>
  </button>
</template>

<style scoped>
.link-btn {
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
  cursor: pointer;
  transition:
    background-color var(--duration-base) var(--easing),
    color var(--duration-base) var(--easing),
    border-color var(--duration-base) var(--easing);
}

.link-btn:hover:not(.is-readonly) {
  background-color: var(--btn-text, var(--color-on));
  color: var(--btn-bg, var(--color-on-text));
  border-color: var(--btn-text, var(--color-on));
}

.link-btn.is-readonly {
  cursor: not-allowed;
  opacity: 0.6;
}

.label {
  pointer-events: none;
}
</style>
