export type ControlType =
  | 'boolean-control'
  | 'trigger-control'
  | 'float-control'
  | 'integer-control'
  | 'string-control'
  | 'enum-control'
  | 'color-control'
  | 'point2d-control'
  | 'point3d-control'
  | 'texture'
  | 'group'
  | 'comment'
  | 'iframe-container'
  | 'link-control'

/** Chataigne colours arrive as [r, g, b, a] floats 0–1 */
export type ChataigneColor = [number, number, number, number]

export interface ControlBase {
  type: ControlType
  labelRaw: string
  customText?: string
  customTextEnabled?: boolean
  /** Resolved label (customText if enabled, otherwise labelRaw) */
  label: string
  showLabel?: boolean
  showValue?: boolean
  controlAddress: string
  itemControlAddress: string
  name: string
  /** Canvas-space position (already offset from centre) */
  positionX: number
  positionY: number
  width: number
  height: number
  textSize?: number
  textColor?: ChataigneColor
  bgColor?: ChataigneColor
  fgColor?: ChataigneColor
  borderColor?: ChataigneColor
  borderColorEnabled?: boolean
  borderWidth?: number
  /** Control-address path for the ON-state (or only) image */
  customImage?: string
  /** Control-address path for the OFF-state image (toggle buttons) */
  toggleImage?: string
  /** Bumped on each customImage uiFeedback so the browser refetches the file
      even though the /fileData URL is unchanged (Chataigne swaps the file). */
  imageVersion?: number
  style?: number
  readOnly?: boolean
  isVisible?: boolean
}

export interface BooleanControl extends ControlBase {
  type: 'boolean-control'
  value: boolean
  momentaryMode?: boolean
  buttonUI?: boolean
  /** Present when the operator styled the boolean as a "Color Rectangle" in
   *  Chataigne: on/off state → colour. Keys "0"/"1", values [r,g,b,a] as 0–255. */
  colorMap?: Record<string, [number, number, number, number]>
}

export interface TriggerControl extends ControlBase {
  type: 'trigger-control'
  triggered: boolean
}

export interface FloatControl extends ControlBase {
  type: 'float-control'
  value: number
  minVal?: number
  maxVal?: number
}

export interface IntegerControl extends ControlBase {
  type: 'integer-control'
  value: number
  minVal?: number
  maxVal?: number
}

export interface StringControl extends ControlBase {
  type: 'string-control'
  value: string
}

export interface ColorControl extends ControlBase {
  type: 'color-control'
  /** [r, g, b, a] floats 0-1 */
  value: ChataigneColor
}

export interface Point2DControl extends ControlBase {
  type: 'point2d-control'
  /** [x, y] floats */
  value: [number, number]
  /** Per-axis bounds; undefined = unbounded (we treat as 0..1 for UI) */
  minVal?: [number, number]
  maxVal?: [number, number]
}

export interface IFrameControl extends ControlBase {
  type: 'iframe-container'
  url: string
}

export interface LinkControl extends ControlBase {
  type: 'link-control'
  /** Raw target as Chataigne sends it (e.g. "/portal" or "portal") */
  dashboardTarget: string
}

export type EnumStyle = 'dropdown' | 'horizontal' | 'vertical'

export interface EnumControl extends ControlBase {
  type: 'enum-control'
  /** Currently-selected option key (the friendly name) */
  value: string
  /** Map of friendly-name → underlying value (we only display the keys) */
  options: Record<string, unknown>
  /** Visual style, set by the dashboard item's /style param */
  enumStyle: EnumStyle
}

/** Native Chataigne dashboard link — clicking navigates to another dashboard */
export interface LinkControl extends ControlBase {
  type: 'link-control'
  /** Slug of the target dashboard (matches /data dashboard `id`) */
  dashboardTarget: string
}

/** Embeds a URL inside the dashboard canvas (Chataigne IFrame item) */
export interface IFrameControl extends ControlBase {
  type: 'iframe-container'
  url: string
}

/** Static text label — no controlAddress, sized by content */
export interface CommentControl {
  type: 'comment'
  text: string
  /** Font size in px */
  fontSize: number
  color: ChataigneColor
  backgroundAlpha: number
  itemControlAddress: string
  positionX: number
  positionY: number
  isVisible?: boolean
}

export type Control =
  | BooleanControl
  | TriggerControl
  | FloatControl
  | IntegerControl
  | StringControl
  | EnumControl
  | ColorControl
  | Point2DControl
  | IFrameControl
  | LinkControl
  | CommentControl
  | (ControlBase & { type: Exclude<ControlType, 'boolean-control' | 'trigger-control' | 'float-control' | 'integer-control' | 'string-control' | 'enum-control' | 'color-control' | 'point2d-control' | 'iframe-container' | 'link-control' | 'comment'> })

export interface Dashboard {
  id: string
  name: string
  width: number
  height: number
  bgColor?: ChataigneColor
  bgImage?: string
  bgImageAlpha?: number
  bgImageScale?: number
  password: string
  unlockOnce?: boolean
  controls: Control[]
}

/** Raw item from the "all" WebSocket payload */
export interface RawItem {
  type: string
  label: string
  customText?: string
  customTextEnabled?: boolean
  showLabel?: boolean
  showValue?: boolean
  value?: unknown
  minVal?: unknown
  maxVal?: unknown
  controlAddress: string
  itemControlAddress: string
  name?: string
  /** Controls: [width, height]. Comments: single number (font size). */
  size: [number, number] | number
  position: [number, number]
  /** Comment fields */
  text?: string
  color?: ChataigneColor
  backgroundAlpha?: number
  textSize?: number
  textColor?: ChataigneColor
  bgColor?: ChataigneColor
  fgColor?: ChataigneColor
  borderColor?: ChataigneColor
  contourColor?: ChataigneColor
  borderColorEnabled?: boolean
  borderWidth?: number
  contourThickness?: number
  customImage?: string
  /** Number for legacy controls; enum items can also send strings like "Vertical Bar" */
  style?: number | string
  /** Enum options as exposed by /data — array of { key, id } objects */
  options?: Array<{ key: string; id: unknown }> | Record<string, unknown>
  /** IFrame: source URL */
  url?: string
  /** DashboardLinkItem: target dashboard ("/portal", "portal", etc.) */
  dashboardTarget?: string
  readOnly?: boolean
  isVisible?: boolean
  momentaryMode?: boolean
  buttonUI?: boolean
  colorMap?: Record<string, [number, number, number, number]>
  items?: RawItem[]
}
