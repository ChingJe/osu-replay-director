/**
 * The ranges of a thumbnail design's numbers, which the strict check refuses beyond and the
 * editor keeps its edits within (`fitElement`), so that whatever the editor makes, the check
 * takes.
 */

import { THUMBNAIL_LIMITS } from './design.ts';
import type { ThumbnailElement, ThumbnailElementType, ThumbnailTextStyle } from './design.ts';

/** The smallest and largest a number may be. */
export type Range = readonly [number, number];

const { coordinate, size } = THUMBNAIL_LIMITS;

/** The numbers every element has: its box and its rotation, degrees. */
export const BOX_RANGES: Readonly<Record<'x' | 'y' | 'w' | 'h' | 'rotation', Range>> = {
  x: [-coordinate, coordinate],
  y: [-coordinate, coordinate],
  w: [0, size],
  h: [0, size],
  rotation: [-360, 360],
};

/** The numbers of each kind of element besides its box. */
export const KIND_RANGES: Readonly<Record<ThumbnailElementType, Readonly<Record<string, Range>>>> =
  {
    bg: { dim: [0, 1], blur: [0, 60], zoom: [1, 3] },
    text: {},
    rect: { alpha: [0, 1], radius: [0, size], outline: [0, 100] },
    badge: { radius: [0, 200], glow: [0, 100] },
    mods: { gap: [0, 2] },
    image: { radius: [0, size], border: [0, 100], alpha: [0, 1] },
  };

/** The numbers of a text's style. */
export const TEXT_STYLE_RANGES: Readonly<Partial<Record<keyof ThumbnailTextStyle, Range>>> = {
  size: [4, 400],
  tracking: [-20, 100],
  outline: [0, 40],
  glow: [0, 100],
  shadowAlpha: [0, 1],
  shadowDistance: [-100, 100],
  shadowBlur: [0, 100],
  plateAlpha: [0, 1],
  plateRadius: [0, 200],
  platePadding: [0, 200],
};

/** `value` within `range`; a number that is not finite becomes the range's nearest end to 0. */
function within(value: number, [min, max]: Range): number {
  if (!Number.isFinite(value)) return Math.min(max, Math.max(min, 0));
  return Math.min(max, Math.max(min, value));
}

/** `fields` with each number `ranges` names kept within its range. */
function fitNumbers<T extends object>(
  fields: T,
  ranges: Readonly<Partial<Record<string, Range>>>,
): T {
  const fitted = { ...fields } as Record<string, unknown>;
  for (const [key, range] of Object.entries(ranges)) {
    const value = fitted[key];
    if (range !== undefined && typeof value === 'number') fitted[key] = within(value, range);
  }
  return fitted as T;
}

/** An angle in degrees as the same turn from -180 up to (not including) 180. */
export function normalRotation(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  const turned = (((degrees + 180) % 360) + 360) % 360;
  return turned - 180;
}

/**
 * `element` within the limits of a design: its numbers in their ranges (its rotation turned into
 * -180 to 180), its name and text no longer than they may be.
 */
export function fitElement<E extends ThumbnailElement>(element: Readonly<E>): E {
  const fitted = fitNumbers(
    { ...element, rotation: normalRotation(element.rotation) },
    { ...BOX_RANGES, ...KIND_RANGES[element.type] },
  ) as E;
  fitted.name = fitted.name.slice(0, THUMBNAIL_LIMITS.name);
  if (fitted.type === 'text') {
    fitted.text = fitted.text.slice(0, THUMBNAIL_LIMITS.text);
    fitted.style = fitNumbers(fitted.style, TEXT_STYLE_RANGES);
  } else if (fitted.type === 'badge') {
    fitted.text = fitted.text.slice(0, THUMBNAIL_LIMITS.badgeText);
  }
  return fitted;
}
