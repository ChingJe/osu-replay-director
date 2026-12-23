/** Where the styles for vertical videos stand, px of the 1080 × 1920 frame. */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import type { SetBox } from './geometry.ts';
import type { SetVariant } from './tokens.ts';

export const VERTICAL_BOXES = {
  mapInfo: { x: 120, y: 212, width: 346, height: 108 },
  playerInfo: { x: 470, y: 202, width: 490, height: 140 },
  combo: { x: 120, y: 1361, width: 415, height: 136 },
  pp: { x: 545, y: 1361, width: 415, height: 136 },
  leaderboard: { x: 405, y: 1507, width: 555, height: 76 },
} as const satisfies Record<string, SetBox>;

export const VERTICAL: SetVariant = { id: 'vertical', name: 'Vertical' };

export function verticalPlace(
  type: keyof typeof VERTICAL_BOXES,
): Pick<StylePackManifest, 'orientation' | 'box' | 'place'> {
  const { x, y, width, height } = VERTICAL_BOXES[type];
  return { orientation: 'vertical', box: { width, height }, place: { x, y } };
}

/** A text of a set standing on the baseline `y` instead of centred on it. */
export function onBaseline(text: StyleNode): StyleNode {
  return { ...text, valign: 'baseline' };
}
