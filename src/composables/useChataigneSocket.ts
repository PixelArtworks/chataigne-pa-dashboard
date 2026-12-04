import { ref, reactive } from 'vue'
import type {
  Control, BooleanControl, TriggerControl, FloatControl, IntegerControl,
  StringControl, ColorControl, Point2DControl,
  EnumControl, EnumStyle, IFrameControl, LinkControl,
  CommentControl, Dashboard, RawItem, ChataigneColor,
} from '../types/chataigne'

function parseComment(
  item: RawItem,
  dashSize: { width: number; height: number },
  groupOffset: { x: number; y: number } = { x: 0, y: 0 },
): CommentControl {
  return {
    type: 'comment',
    text: item.text ?? '',
    fontSize: typeof item.size === 'number' ? item.size : 14,
    color: item.color ?? [1, 1, 1, 1],
    backgroundAlpha: item.backgroundAlpha ?? 0,
    itemControlAddress: item.itemControlAddress,
    positionX: item.position[0] + dashSize.width / 2 + groupOffset.x,
    positionY: item.position[1] + dashSize.height / 2 + groupOffset.y,
    isVisible: item.isVisible ?? true,
  }
}

const WS_PORT = 9999
const RECONNECT_DELAY = 3000

// ─── helpers ────────────────────────────────────────────────────────────────

function resolveWsAddress(): string {
  const host = location.hostname
  if (import.meta.env.DEV) return `ws://${host}:${WS_PORT}`
  return `ws://${location.host}`
}

function getControlType(raw: string): string {
  const map: Record<string, string> = {
    Float: 'float-control',
    Integer: 'integer-control',
    Boolean: 'boolean-control',
    String: 'string-control',
    File: 'string-control',
    Trigger: 'trigger-control',
    Point2D: 'point2d-control',
    Point3D: 'point3d-control',
    Color: 'color-control',
    Enum: 'enum-control',
    DashboardCommentItem: 'comment',
    DashboardGroupItem: 'group',
    'Shared Texture': 'texture',
    DashboardLinkItem: 'link-control',
    IFrame: 'iframe-container',
  }
  return map[raw] ?? 'control'
}

function splitAddress(address: string) {
  const i = address.lastIndexOf('/')
  return { itemAddress: address.slice(0, i), uiParameter: address.slice(i + 1) }
}

function parseItem(
  item: RawItem,
  dashSize: { width: number; height: number },
  groupOffset: { x: number; y: number } = { x: 0, y: 0 },
): Control {
  const type = getControlType(item.type) as Control['type']
  const positionX = item.position[0] + dashSize.width / 2 + groupOffset.x
  const positionY = item.position[1] + dashSize.height / 2 + groupOffset.y
  const label = item.customTextEnabled && item.customText ? item.customText : item.label

  const base = {
    type,
    labelRaw: item.label,
    customText: item.customText,
    customTextEnabled: item.customTextEnabled,
    label,
    showLabel: item.showLabel ?? true,
    showValue: item.showValue ?? true,
    controlAddress: item.controlAddress,
    itemControlAddress: item.itemControlAddress,
    name: item.name ?? '',
    positionX,
    positionY,
    width: item.size[0],
    height: item.size[1],
    textSize: item.textSize,
    textColor: item.textColor,
    bgColor: item.bgColor,
    fgColor: item.fgColor,
    borderColor: item.borderColor ?? item.contourColor,
    borderColorEnabled: item.borderColorEnabled,
    borderWidth: item.borderWidth ?? item.contourThickness,
    customImage: item.customImage ?? undefined,
    toggleImage: undefined,
    imageVersion: 0,
    // Chataigne parameter-item display style, as a number. For a numeric item
    // the enum is 0 = "Horizontal Slider", 1 = "Vertical Slider" — BOTH sliders
    // (see DashboardCanvas routing, which treats a bounded numeric as a slider).
    style: typeof item.style === 'number' ? item.style : 0,
    readOnly: item.readOnly ?? false,
    isVisible: item.isVisible ?? true,
  }

  if (type === 'boolean-control') {
    return { ...base, type, value: (item.value as boolean) ?? false, momentaryMode: item.momentaryMode, buttonUI: item.buttonUI, colorMap: item.colorMap } as BooleanControl
  }
  if (type === 'trigger-control') {
    return { ...base, type, triggered: false } as TriggerControl
  }
  if (type === 'float-control' || type === 'integer-control') {
    if (type === 'float-control') {
      return { ...base, type, value: (item.value as number) ?? 0, minVal: item.minVal as number, maxVal: item.maxVal as number } as FloatControl
    }
    return { ...base, type, value: (item.value as number) ?? 0, minVal: item.minVal as number, maxVal: item.maxVal as number } as IntegerControl
  }
  if (type === 'string-control') {
    return { ...base, type, value: typeof item.value === 'string' ? item.value : '' } as StringControl
  }
  if (type === 'color-control') {
    const v = Array.isArray(item.value) ? item.value : [0, 0, 0, 1]
    return {
      ...base,
      type,
      value: [Number(v[0]) || 0, Number(v[1]) || 0, Number(v[2]) || 0, Number(v[3] ?? 1)] as ChataigneColor,
    } as ColorControl
  }
  if (type === 'point2d-control') {
    const v = Array.isArray(item.value) ? item.value : [0, 0]
    const toPair = (raw: unknown, fb: [number, number]): [number, number] => {
      if (Array.isArray(raw) && raw.length >= 2) return [Number(raw[0]) || fb[0], Number(raw[1]) || fb[1]]
      if (typeof raw === 'number')                return [raw, raw]
      return fb
    }
    return {
      ...base,
      type,
      value:  [Number(v[0]) || 0, Number(v[1]) || 0],
      minVal: toPair(item.minVal, [0, 0]),
      maxVal: toPair(item.maxVal, [1, 1]),
    } as Point2DControl
  }
  if (type === 'iframe-container') {
    return { ...base, type, url: typeof item.url === 'string' ? item.url : '' } as IFrameControl
  }
  if (type === 'link-control') {
    // Chataigne's /data exposes the link's destination dashboard id in `target`
    // (e.g. "broadcastStudio"), NOT `dashboardTarget`. Fall back for safety.
    const rawTarget = (item as Record<string, unknown>).target
    return {
      ...base,
      type,
      dashboardTarget:
        typeof rawTarget === 'string' ? rawTarget
        : typeof item.dashboardTarget === 'string' ? item.dashboardTarget
        : '',
    } as LinkControl
  }
  if (type === 'enum-control') {
    // Chataigne /data exposes enum options as an array of {key, id} objects:
    //   options: [{ key: "action1", id: "/states/.../trigger" }, …]
    //   key = friendly name (also the value Chataigne expects back)
    //   id  = underlying value (what was set in Chataigne's enumOptions map)
    const rawOpts = (item as Record<string, unknown>).options
    const options: Record<string, unknown> = {}
    if (Array.isArray(rawOpts)) {
      for (const o of rawOpts as Array<{ key?: unknown; id?: unknown }>) {
        if (o && typeof o === 'object' && 'key' in o) {
          options[String(o.key)] = (o as { id?: unknown }).id
        }
      }
    } else if (rawOpts && typeof rawOpts === 'object') {
      // Fallback: in case Chataigne ever switches to a plain map
      Object.assign(options, rawOpts as Record<string, unknown>)
    }

    // Style indices observed in Chataigne 1.10.x:
    //   -1 = no style set (default → dropdown)
    //   20 = horizontal bar
    //   21 = vertical bar
    let enumStyle: EnumStyle = 'dropdown'
    const rawStyle = item.style
    if (typeof rawStyle === 'number') {
      if      (rawStyle === 20) enumStyle = 'horizontal'
      else if (rawStyle === 21) enumStyle = 'vertical'
    } else if (typeof rawStyle === 'string') {
      const s = rawStyle.toLowerCase()
      if      (s.includes('horizontal')) enumStyle = 'horizontal'
      else if (s.includes('vertical'))   enumStyle = 'vertical'
    }

    return {
      ...base,
      type,
      value:     typeof item.value === 'string' ? item.value : '',
      options,
      enumStyle,
    } as EnumControl
  }

  return base as Control
}

// ─── image URL ──────────────────────────────────────────────────────────────

export function imageUrl(controlAddress: string): string {
  return `/fileData?controlAddress=${encodeURIComponent(controlAddress)}`
}

export function toRgba(color?: ChataigneColor): string {
  if (!color) return 'transparent'
  const [r, g, b, a] = color
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`
}

// ─── composable ─────────────────────────────────────────────────────────────

export function useChataigneSocket() {
  const isConnected = ref(false)
  const dashboards  = reactive<Dashboard[]>([])
  /** Emitted whenever a Navigate To action fires — value is the target dashboard name. */
  const navigateTo  = ref<string | null>(null)
  const byItemAddress   = new Map<string, Control>()
  /** One controlAddress can be referenced by multiple dashboard items
      (e.g. the same enum exposed as Dropdown + H-Bar + V-Bar).  All of them
      need to receive feedback updates, so we keep a list per address. */
  const byControlAddress = new Map<string, Control[]>()

  function indexCtrl(ctrl: Control) {
    byItemAddress.set(ctrl.itemControlAddress, ctrl)
    if (!('controlAddress' in ctrl) || !ctrl.controlAddress) return
    const list = byControlAddress.get(ctrl.controlAddress) ?? []
    list.push(ctrl)
    byControlAddress.set(ctrl.controlAddress, list)
  }

  let ws: WebSocket | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null

  async function fetchInitialData() {
    try {
      const res = await fetch('/data')
      if (!res.ok) return
      const payload = await res.json() as Record<string, unknown>
      handleAll(payload)
    } catch {
      // Chataigne not ready yet — WebSocket reconnect will retry
    }
  }

  function connect() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }

    ws = new WebSocket(resolveWsAddress())

    ws.onopen = () => {
      isConnected.value = true
      fetchInitialData()
    }

    ws.onclose = () => {
      isConnected.value = false
      reconnectTimer = setTimeout(connect, RECONNECT_DELAY)
    }

    ws.onerror = () => { ws?.close() }

    ws.onmessage = (event: MessageEvent) => {
      try { dispatch(JSON.parse(event.data as string)) }
      catch { /* ignore malformed frames */ }
    }
  }

  function dispatch(payload: Record<string, unknown>) {
    if (payload.refresh) { location.reload(); return }

    switch (payload.dataType) {
      case 'all':           handleAll(payload);           break
      case 'feedback':
        if (payload.feedbackType === 'uiFeedback') handleUiFeedback(payload)
        else handleFeedback(payload)
        break
      case 'dashboardFeedback': handleDashboardFeedback(payload); break
    }
  }

  // ── all ─────────────────────────────────────────────────────────────────

  function handleAll(payload: Record<string, unknown>) {
    dashboards.splice(0)
    byItemAddress.clear()
    byControlAddress.clear()

    const items = (payload.items as Record<string, unknown>[]) ?? []

    items.forEach((rawDash) => {
      const dash: Dashboard = {
        id: rawDash.id as string,
        name: rawDash.name as string,
        width: (rawDash.size as number[])[0],
        height: (rawDash.size as number[])[1],
        bgColor: rawDash.bgColor as ChataigneColor | undefined,
        bgImage: rawDash.bgImage as string | undefined,
        bgImageAlpha: rawDash.bgImageAlpha as number | undefined,
        bgImageScale: rawDash.bgImageScale as number | undefined,
        password: (rawDash.password as string) ?? '',
        unlockOnce: rawDash.unlockOnce as boolean | undefined,
        controls: [],
      }

      const size = { width: dash.width, height: dash.height }

      ;(rawDash.items as RawItem[] | undefined)?.forEach((item) => {
        const itemType = getControlType(item.type)

        if (itemType === 'comment') {
          const comment = parseComment(item, size)
          dash.controls.push(comment as unknown as Control)
          return
        }

        if (itemType === 'group') {
          const gx = item.position[0]
          const gy = item.position[1]
          // The group's own box. Chataigne paints it (background + contour); the
          // web client used to drop it, so grouped controls floated loose on the
          // canvas. Push it FIRST so it sits behind its children, and let the
          // theme decide whether it shows (--group-panel-display, default none).
          dash.controls.push(parseItem(item, size))
          item.items?.forEach((child) => {
            if (getControlType(child.type) === 'comment') {
              const comment = parseComment(child, size, { x: gx, y: gy })
              dash.controls.push(comment as unknown as Control)
              return
            }
            const ctrl = parseItem(child, size, { x: gx, y: gy })
            dash.controls.push(ctrl)
          })
        } else {
          const ctrl = parseItem(item, size)
          dash.controls.push(ctrl)
        }
      })

      dashboards.push(dash)
    })

    // Index the REACTIVE control proxies, not the raw objects. `dashboards` is
    // reactive, so its nested controls only become reactive proxies after being
    // pushed. Indexing the raw objects (as we did while building `dash`) meant
    // every live mutation — value feedback, customImage, imageVersion,
    // triggered — hit the raw object and never triggered a component re-render,
    // so all WS-driven updates appeared only after a manual page refresh.
    dashboards.forEach(dash =>
      dash.controls.forEach(ctrl => {
        if (ctrl.type !== 'comment' && ctrl.type !== 'group') indexCtrl(ctrl)
      }),
    )
  }

  // ── value feedback ───────────────────────────────────────────────────────

  function handleFeedback(payload: Record<string, unknown>) {
    // Navigate To variable — set navigateTo ref so App.vue can switch dashboards
    if ((payload.controlAddress as string)?.endsWith('/navigateTo')) {
      navigateTo.value = payload.value as string
    }

    const ctrls = byControlAddress.get(payload.controlAddress as string)
    if (!ctrls?.length) return

    for (const ctrl of ctrls) {
      if (ctrl.type === 'trigger-control') {
        const t = ctrl as TriggerControl
        t.triggered = true
        setTimeout(() => { t.triggered = false }, 200)
      } else if ('value' in ctrl) {
        ;(ctrl as BooleanControl | FloatControl | IntegerControl).value = payload.value as never
      }
    }
  }

  // ── UI feedback ──────────────────────────────────────────────────────────

  function handleUiFeedback(payload: Record<string, unknown>) {
    const { itemAddress, uiParameter } = splitAddress(payload.controlAddress as string)
    // uiFeedback addresses are prefixed with "/dashboards" (e.g.
    // /dashboards/broadcastStudio/dashboard/item11/customImage) but items are
    // indexed by their itemControlAddress WITHOUT that prefix
    // (/broadcastStudio/dashboard/item11). Try both so live feedback matches.
    const ctrl =
      byItemAddress.get(itemAddress) ??
      byItemAddress.get(itemAddress.replace(/^\/dashboards/, ''))
    if (!ctrl) return

    switch (uiParameter) {
      case 'customImage':
        // The file behind customImage was swapped (e.g. logo enum changed).
        // KEEP the existing customImage controlAddress — it came from /data in
        // the "/dashboards/…" form that /fileData accepts. Do NOT rebuild it
        // from `itemAddress`: the uiFeedback address lacks the /dashboards
        // prefix, so the rebuilt URL 404s and the image goes blank. Just bump
        // the version to force a refetch of the (now-updated) file.
        if (!payload.value) {
          ctrl.customImage = undefined
        } else {
          if (!ctrl.customImage) ctrl.customImage = `${itemAddress}/customImage`
          ctrl.imageVersion = (ctrl.imageVersion ?? 0) + 1
        }
        break
      case 'toggleImage':
        // OFF-state image — this is the fix the original dashboard lacked
        ctrl.toggleImage = payload.value ? `${itemAddress}/toggleImage` : undefined
        break
      case 'isVisible':
        ctrl.isVisible = payload.value as boolean
        break
      case 'readOnly':
        ctrl.readOnly = payload.value as boolean
        break
      case 'showLabel':
        ctrl.showLabel = payload.value as boolean
        break
      case 'textColor':
        ctrl.textColor = payload.value as ChataigneColor
        break
      case 'backgroundColor':
        ctrl.bgColor = payload.value as ChataigneColor
        break
      case 'foregroundColor':
        ctrl.fgColor = payload.value as ChataigneColor
        break
      case 'borderColor':
        if (payload.enabled) ctrl.borderColor = payload.value as ChataigneColor
        ctrl.borderColorEnabled = payload.enabled as boolean
        break
      case 'textSize':
        ctrl.textSize = payload.value as number
        break
      case 'customText':
        if (payload.enabled) {
          ctrl.customText = payload.value as string
          ctrl.customTextEnabled = true
          ctrl.label = payload.value as string
        } else {
          ctrl.customTextEnabled = false
          ctrl.label = ctrl.labelRaw
        }
        break
      case 'viewUISize': {
        const v = payload.value as number[]
        ctrl.width = v[0]
        ctrl.height = v[1]
        break
      }
      case 'viewUIPosition': {
        const dash = dashboards.find(d => d.controls.includes(ctrl))
        if (dash) {
          const v = payload.value as number[]
          ctrl.positionX = v[0] + dash.width / 2
          ctrl.positionY = v[1] + dash.height / 2
        }
        break
      }
      // Layout change (add, remove, reorder, style) — re-fetch full state
      case 'style':
        fetchInitialData()
        break
    }
  }

  // ── dashboard feedback ───────────────────────────────────────────────────

  function handleDashboardFeedback(payload: Record<string, unknown>) {
    const { uiParameter } = splitAddress(payload.controlAddress as string)

    switch (uiParameter) {
      case 'backgroundImage':
      case 'canvasSize':
      case 'style':
        fetchInitialData()
        break
      case 'backgroundColor':
        dashboards.forEach(d => { d.bgColor = payload.value as ChataigneColor })
        break
    }
  }

  // ── send ─────────────────────────────────────────────────────────────────

  // Chataigne does NOT echo uiFeedback (e.g. a customImage swap) back to the
  // client that made the originating change — so the panel that changes the
  // logo enum never receives its own Logo Preview update and shows a stale
  // image until a manual refresh. After we send anything, refresh image-bearing
  // controls (their /fileData file may have changed as a side effect). Two
  // passes cover fast + slower server-side swaps. Debounced across rapid sends.
  let imgRefreshTimers: ReturnType<typeof setTimeout>[] = []
  function scheduleImageRefresh() {
    imgRefreshTimers.forEach(clearTimeout)
    imgRefreshTimers = [400, 1500].map(delay => setTimeout(() => {
      byItemAddress.forEach(c => {
        if (c.customImage) c.imageVersion = (c.imageVersion ?? 0) + 1
      })
    }, delay))
  }

  function sendFeedback(address: string, value: unknown) {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ controlAddress: address, value }))
    }
    scheduleImageRefresh()
  }

  connect()

  return { isConnected, dashboards, sendFeedback, navigateTo }
}
