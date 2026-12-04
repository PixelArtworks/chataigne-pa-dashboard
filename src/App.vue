<script setup lang="ts">
import { computed, reactive, ref, watch, onMounted } from 'vue'
import { useChataigneSocket } from './composables/useChataigneSocket'
import DashboardCanvas from './components/DashboardCanvas.vue'
import ConnectionStatus from './components/ConnectionStatus.vue'
import PasswordGate from './components/PasswordGate.vue'
import { IS_BAT } from './composables/brand'

// BAT: the logo was baked into the (now discarded) white background image, so
// render the reversed white logo as fixed header chrome instead.
const isBat = IS_BAT

const { isConnected, dashboards, sendFeedback, navigateTo } = useChataigneSocket()

// ── URL params ────────────────────────────────────────────────────────────────
// ?disableList=true               hide the floating dashboard switcher (nav bar)
// ?disableMenu=true               hide the hamburger button + settings drawer
// ?disableChrome=true             hide BOTH of the above at once (full kiosk lock)
// ?hideFromNav=id1,id2,…          hide specific pages from the nav (blacklist)
// ?showOnly=id1,id2,…             show ONLY these pages in the nav (whitelist)
//   hideFromNav / showOnly affect only the visible nav chips — every page stays
//   reachable via link buttons, hash (#/Name) and Navigate-To.
// Read modifiers from the query string AND from any "?…" appended to the hash,
// so both `?x=1#/Page` and the intuitive `#/Page?x=1` work.
const params = new URLSearchParams(
  [
    location.search.replace(/^\?/, ''),
    location.hash.includes('?') ? location.hash.slice(location.hash.indexOf('?') + 1) : '',
  ].filter(Boolean).join('&'),
)
// disableChrome is a convenience that implies both disableList and disableMenu.
const disableChrome = params.get('disableChrome') === 'true'
const disableList = disableChrome || params.get('disableList') === 'true'
const disableMenu = disableChrome || params.get('disableMenu') === 'true'
// ?fullscreen=true (alias ?fs=true) — enter fullscreen automatically. Browsers
// block requestFullscreen without a user gesture, so we try immediately and
// also arm a one-shot listener to go fullscreen on the first tap/keypress.
const fullscreenOnLoad = params.get('fullscreen') === 'true' || params.get('fs') === 'true'
const hideFromNav = new Set(
  (params.get('hideFromNav') ?? '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean),
)
// Whitelist inverse of hideFromNav — when non-empty, ONLY these ids/names appear
// in the nav. Other pages stay reachable via links / hash / Navigate-To.
const showOnly = new Set(
  (params.get('showOnly') ?? '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean),
)

// ── active dashboard + hash routing ──────────────────────────────────────────
// Hash format: #/DashboardName (matches by name, falls back to first)
const activeId = ref<string | null>(null)

function nameFromHash(): string {
  if (!location.hash.startsWith('#/')) return ''
  const raw = location.hash.slice(2)
  const qi = raw.indexOf('?')            // strip any "?…" query living on the hash
  return decodeURIComponent(qi >= 0 ? raw.slice(0, qi) : raw)
}

/** Match a hash / navigate-to target case-insensitively, by id OR name. */
function findDashboard(key: string) {
  const k = key.trim().toLowerCase()
  return dashboards.find(d => d.id.toLowerCase() === k || d.name.toLowerCase() === k)
}

function applyHash() {
  const name = nameFromHash()
  if (!name) return
  const match = findDashboard(name)
  if (match) activeId.value = match.id
}

// Apply hash once dashboards arrive
watch(() => dashboards.length, (len) => { if (len > 0) applyHash() })

// Navigate To — triggered by Chataigne actions that set the Navigate To variable
watch(navigateTo, (name) => {
  if (!name) return
  const match = findDashboard(String(name))
  if (match) selectDashboard(match.id)
})

function selectDashboard(id: string) {
  activeId.value = id
  const dash = dashboards.find(d => d.id === id)
  if (dash) {
    const qs = location.search
    history.replaceState(null, '', `#/${encodeURIComponent(dash.name)}${qs}`)
  }
}

/**
 * Resolves a target string from a Chataigne `DashboardLinkItem` (typically
 * "/dashboardId" with a leading slash, sometimes the bare id, occasionally
 * a niceName) and switches to the matching dashboard.
 */
function navigateToTarget(target: string) {
  if (!target) return
  const stripped = target.startsWith('/') ? target.slice(1) : target
  const match =
    dashboards.find(d => d.id   === stripped) ??
    dashboards.find(d => d.id   === target)   ??
    dashboards.find(d => d.name === stripped) ??
    dashboards.find(d => d.name === target)
  if (match) selectDashboard(match.id)
  else console.warn(`[Navigate] Unknown dashboard target: ${target}`)
}

const activeDashboard = computed(() => {
  if (!dashboards.length) return null
  // Default to the first nav-visible page (honours showOnly / passwords) so a
  // `?showOnly=Maintenance` panel actually lands ON Maintenance, not page 0.
  return dashboards.find(d => d.id === activeId.value) ?? navDashboards.value[0] ?? dashboards[0]
})

// ── password gate ─────────────────────────────────────────────────────────────
// A dashboard can carry a Chataigne password; we show a PIN keypad over it until
// the right code is entered. Honour the dashboard's `unlockOnce` flag:
//   unlockOnce = true  → once unlocked it stays unlocked for the session
//   unlockOnce = false → re-lock every time you leave the page
const unlockedIds = reactive(new Set<string>())

const isLocked = computed(() => {
  const d = activeDashboard.value
  return !!d && !!d.password && !unlockedIds.has(d.id)
})

function unlockActive() {
  const d = activeDashboard.value
  if (d) unlockedIds.add(d.id)
}

// Re-lock a page on leave unless it's flagged "unlock once".
watch(activeId, (_newId, oldId) => {
  const left = dashboards.find(d => d.id === oldId)
  if (left && left.password && !left.unlockOnce) unlockedIds.delete(left.id)
})

/**
 * Dashboards eligible for the floating top-nav. Two filters:
 *   1. Passworded dashboards are admin-only — no point in advertising them.
 *   2. Anything explicitly listed in ?hideFromNav= (sub-pages reached only
 *      via DashboardLinkItem buttons, e.g. Portal Presentations).
 *
 * Hash routing, navigate-to, and link buttons still resolve against the
 * full `dashboards` array — only the visible chip list is filtered.
 */
const navDashboards = computed(() =>
  dashboards.filter(d =>
    !d.password &&
    !hideFromNav.has(d.id.toLowerCase()) &&
    !hideFromNav.has(d.name.toLowerCase()) &&
    (showOnly.size === 0 || showOnly.has(d.id.toLowerCase()) || showOnly.has(d.name.toLowerCase())),
  ),
)

// Show the nav whenever the project has >1 page and at least one survives the
// filter — so `?showOnly=OnePage` shows that page's chip instead of vanishing.
const showList = computed(() => !disableList && dashboards.length > 1 && navDashboards.value.length >= 1)

// ── settings drawer ───────────────────────────────────────────────────────────
const menuOpen = ref(false)
const isFullscreen = ref(false)

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen()
  } else {
    document.exitFullscreen()
  }
}

function requestFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => { /* blocked — will retry on gesture */ })
  }
}

onMounted(() => {
  document.addEventListener('fullscreenchange', () => {
    isFullscreen.value = !!document.fullscreenElement
  })

  // React to hash changes (browser back/forward, deep links). selectDashboard
  // uses replaceState (no hashchange), so this only fires for genuine changes.
  window.addEventListener('hashchange', applyHash)

  // Kiosk lock: block pinch-zoom and double-tap-zoom so the panel behaves like
  // an appliance. iOS Safari ignores `user-scalable=no`, so cancel the gesture
  // events it fires (and any 2-finger touchmove / rapid double-tap) directly.
  const preventGesture = (e: Event) => e.preventDefault()
  document.addEventListener('gesturestart', preventGesture)
  document.addEventListener('gesturechange', preventGesture)
  document.addEventListener('gestureend', preventGesture)
  document.addEventListener('touchmove', (e: TouchEvent) => {
    if (e.touches.length > 1) e.preventDefault()
  }, { passive: false })
  let lastTouchEnd = 0
  document.addEventListener('touchend', (e: TouchEvent) => {
    if (e.timeStamp - lastTouchEnd <= 300) e.preventDefault()
    lastTouchEnd = e.timeStamp
  }, { passive: false })

  if (fullscreenOnLoad) {
    requestFullscreen() // best-effort immediate (often blocked without a gesture)
    const onFirstGesture = () => {
      requestFullscreen()
      window.removeEventListener('pointerdown', onFirstGesture)
      window.removeEventListener('keydown', onFirstGesture)
    }
    window.addEventListener('pointerdown', onFirstGesture)
    window.addEventListener('keydown', onFirstGesture)
  }
})
</script>

<template>
  <div class="app">

    <!-- Splash: waiting for first connection -->
    <div v-if="!isConnected && dashboards.length === 0" class="splash">
      <p class="splash-label">WAITING FOR CHATAIGNE</p>
    </div>

    <template v-else-if="activeDashboard">

      <!-- Full-viewport canvas -->
      <main class="stage">
        <DashboardCanvas
          :dashboard="activeDashboard"
          :send-feedback="sendFeedback"
          :on-navigate="navigateToTarget"
        />
      </main>

      <!-- PIN keypad shown over a passworded dashboard until unlocked -->
      <PasswordGate
        v-if="isLocked && activeDashboard"
        :dashboard="activeDashboard"
        @unlock="unlockActive"
      />

      <!-- BAT reversed logo (header chrome) -->
      <img v-if="isBat" class="bat-logo" src="/bat-logo-white.png" alt="BAT — A Better Tomorrow" />

      <!-- Floating dashboard list (top-left) -->
      <nav v-if="showList" class="dash-list">
        <button
          v-for="dash in navDashboards"
          :key="dash.id"
          class="dash-btn"
          :class="{ 'is-active': dash.id === activeDashboard.id }"
          @click="selectDashboard(dash.id)"
        >{{ dash.name }}</button>
      </nav>

      <!-- Hamburger button (top-right) -->
      <button
        v-if="!disableMenu"
        class="hamburger"
        :class="{ 'is-open': menuOpen }"
        aria-label="Open settings"
        @click="menuOpen = true"
      >
        <span class="bar" />
        <span class="bar" />
        <span class="bar" />
      </button>

      <!-- Drawer overlay -->
      <Transition name="fade">
        <div v-if="menuOpen" class="overlay" @click.self="menuOpen = false">
          <Transition name="slide" appear>
            <div class="drawer">
              <button class="drawer-close" aria-label="Close" @click="menuOpen = false">
                <span class="bar" /><span class="bar" />
              </button>

              <h2 class="drawer-heading">Settings</h2>

              <ul class="drawer-actions">
                <li>
                  <button @click="toggleFullscreen">
                    {{ isFullscreen ? 'Exit Fullscreen' : 'Fullscreen' }}
                  </button>
                </li>
              </ul>

              <div class="drawer-footer">
                <div class="status-row">
                  <span>WebSocket</span>
                  <span :class="isConnected ? 'ok' : 'err'">
                    {{ isConnected ? 'Connected' : 'Disconnected' }}
                  </span>
                </div>
              </div>
            </div>
          </Transition>
        </div>
      </Transition>

    </template>

    <!-- Connection dot (top-right, behind hamburger in z-order) -->
    <ConnectionStatus :connected="isConnected" />

  </div>
</template>

<style scoped>
/* ── base ───────────────────────────────────────────────────────────────── */

.app {
  width: 100%;
  height: 100%;
  background: var(--color-bg);
}

/* ── splash ─────────────────────────────────────────────────────────────── */

.splash {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.splash-label {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: var(--color-muted);
}

/* ── stage ──────────────────────────────────────────────────────────────── */

.stage {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

/* BAT header logo — sits just below the nav bar, centred */
.bat-logo {
  position: fixed;
  top: clamp(62px, 7.6vh, 168px);
  left: 50%;
  transform: translateX(-50%);
  height: clamp(44px, 6vh, 132px);
  width: auto;
  z-index: 40;
  pointer-events: none;
  user-select: none;
}

/* ── floating dashboard list ────────────────────────────────────────────── */

.dash-list {
  position: fixed;
  top: var(--space-2);
  left: var(--space-2);
  z-index: 50;
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
}

.dash-btn {
  height: 32px;
  padding: 0 var(--space-3);
  font-family: var(--font-body);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: var(--tracking-button, 0.04em);
  text-transform: uppercase;
  color: var(--color-muted);
  background: var(--color-surface);
  border: var(--border);
  border-radius: var(--radius-sm);
  transition:
    color var(--duration-base) var(--easing),
    background var(--duration-base) var(--easing);
}

.dash-btn:hover {
  color: var(--color-text);
}

.dash-btn.is-active {
  color: var(--color-on-text);
  background: var(--color-on);
  border-color: var(--color-on);
}

/* ── hamburger ──────────────────────────────────────────────────────────── */

.hamburger {
  position: fixed;
  top: var(--space-2);
  right: var(--space-2);
  z-index: 100;
  width: 36px;
  height: 36px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  background: var(--color-surface);
  border: var(--border);
  border-radius: var(--radius-sm);
}

.hamburger .bar {
  display: block;
  width: 14px;
  height: 1px;
  background: var(--color-muted);
  transition:
    transform var(--duration-base) var(--easing),
    opacity var(--duration-base) var(--easing);
}

.hamburger:hover .bar {
  background: var(--color-text);
}

/* ── drawer overlay ─────────────────────────────────────────────────────── */

.overlay {
  position: fixed;
  inset: 0;
  z-index: 200;
  background: rgba(7, 7, 7, 0.7);
}

.drawer {
  position: fixed;
  top: 0;
  right: 0;
  width: 260px;
  height: 100%;
  background: var(--color-surface);
  border-left: var(--border);
  display: flex;
  flex-direction: column;
  padding: var(--space-6);
  gap: var(--space-6);
}

.drawer-close {
  position: absolute;
  top: var(--space-3);
  right: var(--space-3);
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
}

/* X icon — two bars rotated */
.drawer-close .bar {
  position: absolute;
  display: block;
  width: 14px;
  height: 1px;
  background: var(--color-muted);
  transition: background var(--duration-fast);
}

.drawer-close .bar:first-child { transform: rotate(45deg); }
.drawer-close .bar:last-child  { transform: rotate(-45deg); }

.drawer-close:hover .bar {
  background: var(--color-text);
}

.drawer-heading {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: var(--color-text);
  margin-top: var(--space-4);
}

.drawer-actions {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.drawer-actions button {
  width: 100%;
  height: 36px;
  padding: 0 var(--space-3);
  text-align: left;
  font-family: var(--font-body);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: var(--tracking-button, 0.04em);
  text-transform: uppercase;
  color: var(--color-muted);
  background: transparent;
  border: var(--border);
  border-radius: var(--radius-sm);
  transition: color var(--duration-base) var(--easing);
}

.drawer-actions button:hover {
  color: var(--color-text);
}

.drawer-footer {
  margin-top: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.status-row {
  display: flex;
  justify-content: space-between;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-muted);
}

.status-row .ok  { color: var(--color-connected); }
.status-row .err { color: var(--color-disconnected); opacity: 1; }

/* ── transitions ────────────────────────────────────────────────────────── */

.fade-enter-active,
.fade-leave-active { transition: opacity 200ms var(--easing); }
.fade-enter-from,
.fade-leave-to     { opacity: 0; }

.slide-enter-active,
.slide-leave-active { transition: transform 240ms var(--easing); }
.slide-enter-from,
.slide-leave-to     { transform: translateX(100%); }
</style>
