// Brand detection + BAT colour normalisation.
//
// The Chataigne operator assigns an arbitrary background colour to every
// control. Under the BAT theme we discard those ad-hoc colours and instead
// classify each into a small semantic set, so the dashboard reads with one
// coherent palette (neutral surface + cyan accent, green = go, magenta = stop)
// instead of a rainbow. Other brands are unaffected.

import type { ChataigneColor } from '../types/chataigne'

// Resolve the brand from ?brand= and stamp it on <html> immediately, before the
// app (or any other module that reads IS_BAT) evaluates. main.ts imports this
// module first so this side effect runs ahead of everything else — ES import
// hoisting means a plain statement in main.ts would run too late.
export const BRAND = new URLSearchParams(location.search).get('brand') || 'pa'
document.documentElement.setAttribute('data-brand', BRAND)
export const IS_BAT = BRAND === 'bat'

export type Role = 'positive' | 'danger' | 'neutral'

/**
 * Map a Chataigne control colour to a BAT semantic role.
 *   green-dominant            → positive  (Start / Show / Enable / Yes)
 *   bright pure red           → danger    (No / Power off / Stop)
 *   everything else           → neutral   (nav, titles, utilities, blues…)
 *
 * Deliberately conservative: only clearly green or clearly red buttons pick up
 * an accent, so the operator's dark maroons / indigos / oranges all normalise
 * to the neutral surface rather than being mis-flagged as danger.
 */
export function classifyRole(color?: ChataigneColor): Role {
  if (!color) return 'neutral'
  const r = color[0] * 255
  const g = color[1] * 255
  const b = color[2] * 255
  // Danger only for a near-pure bright red (e.g. #8c0000 "NO"). Kept tight so
  // dark browns / maroons the operator used decoratively don't read as alerts.
  if (r > 120 && g < 25 && b < 25) return 'danger'
  if (g > 90 && g >= r + 20 && g >= b + 20) return 'positive'
  return 'neutral'
}
