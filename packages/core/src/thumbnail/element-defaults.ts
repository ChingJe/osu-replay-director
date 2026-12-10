/** The layers a user adds to a thumbnail, with their defaults. */

import { copyData } from '../field-checks.ts';
import { STATUS_TEXT } from '../text-status.ts';
import type {
  BadgeElement,
  ImageElement,
  ModsElement,
  RectElement,
  TextElement,
  ThumbnailElement,
  ThumbnailTextStyle,
} from './design.ts';

/** How new text looks before it is styled. */
const DEFAULT_TEXT_STYLE: Readonly<ThumbnailTextStyle> = Object.freeze<ThumbnailTextStyle>({
  font: 'condensed',
  weight: 800,
  size: 48,
  italic: false,
  uppercase: false,
  align: 'left',
  tracking: 0,
  fit: true,
  fill: { kind: 'solid', colour: '#ffffff' },
  outline: 0,
  outlineColour: '#0b0e16',
  glow: 0,
  glowColour: 'accent',
  shadow: true,
  shadowColour: '#000000',
  shadowAlpha: 0.6,
  shadowDistance: 4,
  shadowBlur: 14,
  plate: false,
  plateColour: '#0b0e16',
  plateAlpha: 0.6,
  plateRadius: 12,
  platePadding: 14,
});

type Box = Pick<ThumbnailElement, 'id' | 'name' | 'x' | 'y' | 'w' | 'h'>;

function base(box: Box): Omit<ThumbnailElement, 'type'> {
  return { ...box, rotation: 0, hidden: false, locked: false } as Omit<ThumbnailElement, 'type'>;
}

/** A text element `text` at `x`, `y`, `w` wide (its height follows from its lines). */
export function textElement(
  id: string,
  name: string,
  [x, y, w]: readonly [number, number, number],
  content: string,
  style: Partial<ThumbnailTextStyle> = {},
): TextElement {
  const full = { ...copyData(DEFAULT_TEXT_STYLE as ThumbnailTextStyle), ...style };
  return {
    ...base({ id, name, x, y, w, h: Math.round(full.size * 1.12) }),
    type: 'text',
    text: content,
    style: full,
  };
}

export function rectElement(
  id: string,
  name: string,
  [x, y, w, h]: readonly [number, number, number, number],
  change: Partial<RectElement> = {},
): RectElement {
  return {
    ...base({ id, name, x, y, w, h }),
    type: 'rect',
    fill: { kind: 'solid', colour: '#0b0e16' },
    alpha: 1,
    radius: 0,
    outline: 0,
    outlineColour: '#ffffff',
    ...change,
  };
}

/** A badge `h` high at `x`, `y` (its width follows from its text). */
export function badgeElement(
  id: string,
  name: string,
  [x, y, h]: readonly [number, number, number],
  change: Partial<BadgeElement> = {},
): BadgeElement {
  return {
    ...base({ id, name, x, y, w: 0, h }),
    type: 'badge',
    source: 'auto',
    text: STATUS_TEXT.fc,
    byStatus: true,
    colour: 'accent',
    textColour: '#0b0e16',
    radius: 10,
    glow: 16,
    font: 'condensed',
    ...change,
  };
}

/** The mod badges, `h` high, in a box `w` wide at `x`, `y`. */
export function modsElement(
  id: string,
  name: string,
  [x, y, w, h]: readonly [number, number, number, number],
  change: Partial<ModsElement> = {},
): ModsElement {
  return {
    ...base({ id, name, x, y, w, h }),
    type: 'mods',
    style: 'filled',
    gap: 0.18,
    showNM: true,
    align: 'left',
    ...change,
  };
}

export function imageElement(
  id: string,
  name: string,
  [x, y, w, h]: readonly [number, number, number, number],
  change: Partial<ImageElement> = {},
): ImageElement {
  return {
    ...base({ id, name, x, y, w, h }),
    type: 'image',
    source: 'avatar',
    shape: 'circle',
    radius: 24,
    border: 6,
    borderColour: 'accent',
    alpha: 1,
    ...change,
  };
}
