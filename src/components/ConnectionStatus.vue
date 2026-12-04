<script setup lang="ts">
defineProps<{ connected: boolean }>()
</script>

<template>
  <div class="status" :class="connected ? 'is-connected' : 'is-disconnected'">
    <span class="dot" />
    <span class="label">{{ connected ? 'CONNECTED' : 'CONNECTING…' }}</span>
  </div>
</template>

<style scoped>
.status {
  position: fixed;
  top: var(--space-2);
  right: 52px; /* clear of the 36px hamburger + 8px margin */
  z-index: 100;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  opacity: 0.5;
  transition: opacity var(--duration-base) var(--easing);
  pointer-events: none;
}

.status.is-connected {
  opacity: 0;
}

.dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}

.is-connected .dot { color: var(--color-connected); }
.is-disconnected .dot { color: var(--color-disconnected); }

.is-disconnected .dot {
  animation: pulse 1.2s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50%       { opacity: 0.2; }
}
</style>
