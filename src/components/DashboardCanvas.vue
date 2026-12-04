<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import type { Dashboard, Control, BooleanControl, TriggerControl, FloatControl, IntegerControl, StringControl, ColorControl, Point2DControl, EnumControl as EnumControlT, IFrameControl, LinkControl, CommentControl } from '../types/chataigne'
import { toRgba } from '../composables/useChataigneSocket'
import { IS_BAT } from '../composables/brand'
import TriggerButton from './controls/TriggerButton.vue'
import ToggleButton from './controls/ToggleButton.vue'
import RangeSlider from './controls/RangeSlider.vue'
import NumberLabel from './controls/NumberLabel.vue'
import IntegerStepper from './controls/IntegerStepper.vue'
import EnumControl from './controls/EnumControl.vue'
import StringInput from './controls/StringInput.vue'
import ColorPicker from './controls/ColorPicker.vue'
import StatusLight from './controls/StatusLight.vue'
import Point2DPad from './controls/Point2DPad.vue'
import IFrameContainer from './controls/IFrameContainer.vue'
import DashboardLink from './controls/DashboardLink.vue'
import DashboardComment from './controls/DashboardComment.vue'

const props = defineProps<{
  dashboard: Dashboard
  sendFeedback: (address: string, value: unknown) => void
  /** Switch dashboards (used by DashboardLinkItem buttons) */
  onNavigate: (target: string) => void
}>()

// ─── canvas scaling ──────────────────────────────────────────────────────────

const viewport = ref({ width: window.innerWidth, height: window.innerHeight })

function updateViewport() {
  viewport.value = { width: window.innerWidth, height: window.innerHeight }
}

onMounted(() => window.addEventListener('resize', updateViewport))
onUnmounted(() => window.removeEventListener('resize', updateViewport))

const scale = computed(() => {
  const sx = viewport.value.width  / props.dashboard.width
  const sy = viewport.value.height / props.dashboard.height
  return Math.min(sx, sy)
})

const canvasStyle = computed(() => ({
  width:  `${props.dashboard.width}px`,
  height: `${props.dashboard.height}px`,
  transform: `scale(${scale.value})`,
  transformOrigin: 'top left',
  // BAT: ignore the operator's per-dashboard white background / blank bg image;
  // the dark-blue canvas token (.canvas) provides the ground instead.
  ...(!IS_BAT && props.dashboard.bgColor
    ? { background: toRgba(props.dashboard.bgColor) }
    : {}),
  ...(!IS_BAT && props.dashboard.bgImage
    ? {
        backgroundImage: `url(/fileData?controlAddress=${encodeURIComponent(props.dashboard.bgImage)})`,
        backgroundSize: `${(props.dashboard.bgImageScale ?? 1) * 100}%`,
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }
    : {}),
}))

const wrapperStyle = computed(() => ({
  width:  `${props.dashboard.width  * scale.value}px`,
  height: `${props.dashboard.height * scale.value}px`,
}))

// ─── control positioning ─────────────────────────────────────────────────────

function controlStyle(ctrl: Control) {
  if (ctrl.type === 'comment') {
    return {
      position: 'absolute' as const,
      left: `${ctrl.positionX}px`,
      top:  `${ctrl.positionY}px`,
    }
  }
  return {
    position: 'absolute' as const,
    left:   `${ctrl.positionX}px`,
    top:    `${ctrl.positionY}px`,
    width:  `${ctrl.width}px`,
    height: `${ctrl.height}px`,
  }
}

// A numeric control renders as a slider when Chataigne styled it as one
// (style 0 = Horizontal Slider, 1 = Vertical Slider) or when it has a bounded
// range (a bounded number is naturally slidable). Unbounded → stepper/label.
function asSlider(ctrl: FloatControl | IntegerControl): boolean {
  if ((ctrl.style ?? 0) >= 1) return true
  return Number.isFinite(ctrl.minVal) && Number.isFinite(ctrl.maxVal)
}

// A readOnly control is a status READOUT, not something to operate — render it as
// a StatusLight (Boolean → green/red LED, Color → its own colour) instead of a
// ToggleButton / ColorPicker. Single general rule: tick "Read Only" on the item
// in Chataigne to turn any Boolean/Color indicator into a status light.
function isReadout(ctrl: { readOnly?: boolean }): boolean {
  return ctrl.readOnly === true
}

// A Boolean renders as a StatusLight when the operator styled it as a "Color
// Rectangle" (colorMap of on/off colours) OR it's a bare readOnly indicator.
// A readOnly boolean styled AS A BUTTON (buttonUI) stays a button (rendered
// read-only) — e.g. the "Good Morning" state button — it must NOT become an LED.
function isStatusBool(ctrl: BooleanControl): boolean {
  return !!ctrl.colorMap || (ctrl.readOnly === true && ctrl.buttonUI !== true)
}

// A Color is a status readout (→ filled StatusLight rectangle) when it's readOnly
// OR bound to a state-machine output (/states/…) — a computed value the operator
// can't set (e.g. ipStatus up/down colours). A settable colour (a customVariable)
// stays an editable ColorPicker.
function isStatusColor(ctrl: ColorControl): boolean {
  return ctrl.readOnly === true || ctrl.controlAddress.startsWith('/states/')
}

// A DashboardGroupItem's own box. Chataigne paints one; the web client now
// emits it too, but only a theme that sets --group-panel-display: block shows
// it, so PA / MODON / BAT are untouched.
function groupStyle(ctrl: Control) {
  const s: Record<string, string> = {}
  if (ctrl.bgColor) s.background = toRgba(ctrl.bgColor)
  if (ctrl.borderColor) s.borderColor = toRgba(ctrl.borderColor)
  if (ctrl.borderWidth) s.borderWidth = `${Math.max(1, ctrl.borderWidth / 2)}px`
  return s
}

// ─── visible controls ────────────────────────────────────────────────────────

const visibleControls = computed(() =>
  props.dashboard.controls.filter(c =>
    c.isVisible !== false &&
    ['boolean-control', 'trigger-control', 'float-control', 'integer-control', 'string-control', 'color-control', 'point2d-control', 'enum-control', 'iframe-container', 'link-control', 'comment', 'group'].includes(c.type)
  )
)
</script>

<template>
  <div class="canvas-wrapper" :style="wrapperStyle">
    <div class="canvas" :style="canvasStyle">
      <template v-for="ctrl in visibleControls" :key="ctrl.itemControlAddress">
        <div :style="controlStyle(ctrl)">

          <!-- A group's own panel (themes opt in; see --group-panel-display) -->
          <div v-if="ctrl.type === 'group'" class="group-panel" :style="groupStyle(ctrl)" />

          <!-- Boolean: a status LED / Color-Rectangle (StatusLight) when readOnly
               or styled with a colorMap; otherwise a pressable ToggleButton. -->
          <template v-if="ctrl.type === 'boolean-control'">
            <StatusLight
              v-if="isStatusBool(ctrl as BooleanControl)"
              :control="(ctrl as BooleanControl)"
              :on-send="sendFeedback"
            />
            <ToggleButton
              v-else
              :control="(ctrl as BooleanControl)"
              :on-send="sendFeedback"
            />
          </template>

          <TriggerButton
            v-else-if="ctrl.type === 'trigger-control'"
            :control="(ctrl as TriggerControl)"
            :on-send="sendFeedback"
          />

          <!-- Float / Integer routing.
               A Chataigne numeric parameter item is a SLIDER: its style enum is
               0 = "Horizontal Slider", 1 = "Vertical Slider" (both sliders — the
               ">=1" test alone wrongly sent the horizontal ones to the stepper).
               So: style>=1 OR a bounded range → RangeSlider (orientation by aspect
               ratio). Only an unbounded numeric falls back to the compact
               stepper / label. -->
          <template v-else-if="ctrl.type === 'float-control' || ctrl.type === 'integer-control'">
            <RangeSlider
              v-if="asSlider(ctrl as FloatControl | IntegerControl)"
              :control="(ctrl as FloatControl | IntegerControl)"
              :on-send="sendFeedback"
            />
            <IntegerStepper
              v-else-if="ctrl.type === 'integer-control'"
              :control="(ctrl as IntegerControl)"
              :on-send="sendFeedback"
            />
            <NumberLabel
              v-else
              :control="(ctrl as FloatControl)"
            />
          </template>

          <EnumControl
            v-else-if="ctrl.type === 'enum-control'"
            :control="(ctrl as EnumControlT)"
            :on-send="sendFeedback"
          />

          <StringInput
            v-else-if="ctrl.type === 'string-control'"
            :control="(ctrl as StringControl)"
            :on-send="sendFeedback"
          />

          <!-- Color control: a readOnly one shows a read-only StatusLight (the
               status colour, no picker); an editable colour keeps the picker. -->
          <template v-else-if="ctrl.type === 'color-control'">
            <StatusLight
              v-if="isStatusColor(ctrl as ColorControl)"
              :control="(ctrl as ColorControl)"
            />
            <ColorPicker
              v-else
              :control="(ctrl as ColorControl)"
              :on-send="sendFeedback"
            />
          </template>

          <Point2DPad
            v-else-if="ctrl.type === 'point2d-control'"
            :control="(ctrl as Point2DControl)"
            :on-send="sendFeedback"
          />

          <IFrameContainer
            v-else-if="ctrl.type === 'iframe-container'"
            :control="(ctrl as IFrameControl)"
          />

          <DashboardLink
            v-else-if="ctrl.type === 'link-control'"
            :control="(ctrl as LinkControl)"
            :on-navigate="onNavigate"
          />

          <DashboardComment
            v-else-if="ctrl.type === 'comment'"
            :control="(ctrl as CommentControl)"
          />

        </div>
      </template>

      <!-- Brand mark, in canvas coordinates so it scales with everything else.
           Hidden unless a theme sets --brand-mark-display. -->
      <div class="brand-mark" aria-hidden="true" />
    </div>
  </div>
</template>

<style scoped>
.canvas-wrapper {
  position: relative;
  margin: 0 auto;
}

.canvas {
  position: relative;
  overflow: hidden;
  background: var(--color-bg);
}

.group-panel {
  display: var(--group-panel-display, none);
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  border-style: solid;
  border-width: var(--border-width);
  border-color: var(--color-border);
  background: var(--color-surface);
  border-radius: var(--radius-md);
  pointer-events: none;
}

.brand-mark {
  display: var(--brand-mark-display, none);
  position: absolute;
  left:   var(--brand-mark-left, 32px);
  top:    var(--brand-mark-top, 24px);
  width:  var(--brand-mark-width, 160px);
  height: var(--brand-mark-height, 68px);
  background-color: var(--brand-mark-color, var(--color-text));
  -webkit-mask-image: var(--brand-mark-url);
  mask-image: var(--brand-mark-url);
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-size: contain;
  mask-size: contain;
  -webkit-mask-position: left center;
  mask-position: left center;
  pointer-events: none;
}
</style>
