<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { Dashboard } from '../types/chataigne'

const props = defineProps<{ dashboard: Dashboard }>()
const emit = defineEmits<{ (e: 'unlock'): void }>()

const entry = ref('')
const error = ref(false)
const pw = computed(() => props.dashboard.password || '')

function check() {
  if (entry.value === pw.value) { emit('unlock') }
  else { error.value = true }   // wrong: flag it; next keypress starts fresh
}

function press(d: string) {
  if (error.value) { error.value = false; entry.value = '' }
  if (entry.value.length >= 16) return
  entry.value += d
  // Auto-submit once the entry reaches the code length (standard PIN behaviour).
  if (pw.value && entry.value.length >= pw.value.length) check()
}
function backspace() { error.value = false; entry.value = entry.value.slice(0, -1) }
function clear()     { error.value = false; entry.value = '' }

// Reset when the locked dashboard changes.
watch(() => props.dashboard.id, () => { entry.value = ''; error.value = false })

const filled = computed(() => entry.value.length)
const slots = computed(() => Math.max(pw.value.length || 4, filled.value))
const keypad = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
</script>

<template>
  <div class="pw-gate">
    <div class="pw-card" :class="{ 'is-error': error }">
      <svg class="pw-lock" viewBox="0 0 24 24" width="40" height="40" aria-hidden="true">
        <path fill="none" stroke="currentColor" stroke-width="1.6"
              d="M7 10V7a5 5 0 0 1 10 0v3" />
        <rect x="4.5" y="10" width="15" height="10.5" rx="2"
              fill="none" stroke="currentColor" stroke-width="1.6" />
        <circle cx="12" cy="15" r="1.4" fill="currentColor" />
      </svg>

      <div class="pw-title">{{ dashboard.name }}</div>
      <div class="pw-sub" :class="{ err: error }">{{ error ? 'Incorrect code' : 'Enter code' }}</div>

      <div class="pw-dots">
        <span v-for="i in slots" :key="i" class="dot" :class="{ on: i <= filled }" />
      </div>

      <div class="pw-keys">
        <button v-for="k in keypad" :key="k" type="button" class="pw-key"
                @pointerdown.prevent="press(k)">{{ k }}</button>
        <button type="button" class="pw-key aux" aria-label="Clear" @pointerdown.prevent="clear">C</button>
        <button type="button" class="pw-key" @pointerdown.prevent="press('0')">0</button>
        <button type="button" class="pw-key aux" aria-label="Backspace" @pointerdown.prevent="backspace">⌫</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pw-gate {
  position: fixed;
  inset: 0;
  /* Below the top nav (z-50) so an operator can still tap another page to leave
     a locked one instead of being trapped; above the canvas so its content is
     hidden until unlocked. */
  z-index: 45;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--color-bg);
  touch-action: none;
}

.pw-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: clamp(10px, 1.6vh, 26px);
  padding: clamp(24px, 4vh, 60px) clamp(28px, 4vw, 72px);
}

.pw-lock {
  width: clamp(36px, 4.4vh, 72px);
  height: clamp(36px, 4.4vh, 72px);
  color: var(--color-muted);
}

.pw-title {
  font-family: var(--font-heading, var(--font-body));
  font-size: clamp(20px, 2.6vh, 46px);
  font-weight: 700;
  letter-spacing: var(--tracking-display, 0.02em);
  text-transform: uppercase;
  color: var(--color-text);
  text-align: center;
}

.pw-sub {
  font-family: var(--font-mono, var(--font-body));
  font-size: clamp(11px, 1.4vh, 22px);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--color-muted);
}
.pw-sub.err { color: var(--color-danger, #e5484d); }

.pw-dots {
  display: flex;
  gap: clamp(10px, 1.4vw, 22px);
  margin: clamp(2px, 0.6vh, 10px) 0;
}
.dot {
  width: clamp(12px, 1.4vh, 22px);
  height: clamp(12px, 1.4vh, 22px);
  border-radius: 50%;
  border: 2px solid var(--color-border);
  background: transparent;
  transition: background var(--duration-fast) var(--easing);
}
.dot.on { background: var(--color-on, var(--color-text)); border-color: var(--color-on, var(--color-text)); }

.pw-keys {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: clamp(10px, 1.4vw, 24px);
}
.pw-key {
  width: clamp(66px, 9vw, 132px);
  height: clamp(66px, 9vw, 132px);
  border-radius: var(--radius-md, 10px);
  border: var(--border-width) solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  font-family: var(--font-body);
  font-size: clamp(24px, 3vw, 52px);
  font-weight: 500;
  touch-action: none;
  transition: background var(--duration-fast) var(--easing), color var(--duration-fast) var(--easing);
}
.pw-key:active { background: var(--color-on, var(--color-text)); color: var(--color-on-text, var(--color-bg)); }
.pw-key.aux { font-size: clamp(18px, 2.2vw, 40px); color: var(--color-muted); }

/* Wrong-code shake */
.pw-card.is-error { animation: shake 0.34s var(--easing); }
@keyframes shake {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-10px); }
  40% { transform: translateX(10px); }
  60% { transform: translateX(-7px); }
  80% { transform: translateX(7px); }
}
</style>
