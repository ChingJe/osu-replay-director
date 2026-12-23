/**
 * The box a clip had before a version of its style gave it another size. A box the person sized
 * is scaled by the change in the style's natural size, which cannot be undone from the result
 * (where it stays depends on the size), so the box it had is kept beside the options, with the
 * style's place it was made for and the box it was given. While the clip still has that box, every
 * later change is made from the box kept, so that going to other versions and back gives the box
 * there was; a box the person moved or sized meanwhile is theirs, and the one kept is dropped.
 */

import { KEPT_BOX_KEY } from '../styles/kept-options.ts';
import { MAX_OPTIONS } from '../styles/option-schema.ts';
import type { OptionValue, OptionValues } from '../styles/option-schema.ts';
import type { LayoutRect, StylePlace } from '../styles/reference-frame.ts';

/**
 * What was kept: the box, the place of the style it was made for (null: a style that was not
 * known, or a box the person did not size, so that it is never changed with the style), and the box it was given.
 */
export interface KeptBox {
  readonly origin: LayoutRect;
  readonly place: StylePlace | null;
  readonly shown: LayoutRect | null;
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function isRect(value: unknown): value is LayoutRect {
  if (typeof value !== 'object' || value === null) return false;
  const rect = value as Record<string, unknown>;
  return [rect.x, rect.y, rect.width, rect.height].every(isNumber);
}

function isPlace(value: unknown): value is StylePlace {
  if (typeof value !== 'object' || value === null) return false;
  const place = value as { placement?: unknown; defaultBox?: unknown };
  if (place.placement === 'anchored') return true;
  if (place.placement !== 'box' && place.placement !== 'fill') return false;
  const box = place.defaultBox as { width?: unknown; height?: unknown } | undefined;
  return box !== undefined && isNumber(box.width) && isNumber(box.height);
}

/** The box kept in `options`, when there is a well-formed one. */
export function keptBoxOf(options: OptionValues): KeptBox | undefined {
  const text = Object.hasOwn(options, KEPT_BOX_KEY) ? options[KEPT_BOX_KEY] : undefined;
  if (typeof text !== 'string') return undefined;
  try {
    const found = JSON.parse(text) as { origin?: unknown; place?: unknown; shown?: unknown };
    if (!isRect(found.origin) || (found.place !== null && !isPlace(found.place))) return undefined;
    if (found.shown !== null && !isRect(found.shown)) return undefined;
    return { origin: found.origin, place: found.place as StylePlace | null, shown: found.shown };
  } catch {
    return undefined;
  }
}

/**
 * `options` with the box `kept` kept in them, or without one when it is null or when a style with
 * the most options there may be leaves no place for it (the stored form holds no more).
 */
export function withKeptBox(
  options: OptionValues,
  kept: KeptBox | null,
): Record<string, OptionValue> {
  const rest = Object.fromEntries(Object.entries(options).filter(([key]) => key !== KEPT_BOX_KEY));
  if (kept === null || Object.keys(rest).length >= MAX_OPTIONS) return rest;
  return { ...rest, [KEPT_BOX_KEY]: JSON.stringify(kept) };
}

/** Whether two boxes are the same (a clip without a box of its own is null). */
export function sameBox(a: LayoutRect | null, b: LayoutRect | null): boolean {
  if (a === null || b === null) return a === b;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** Whether two styles are placed alike: by themselves, or in a box of the same natural size. */
export function samePlace(a: StylePlace, b: StylePlace): boolean {
  if (a.placement === 'anchored' || b.placement === 'anchored') return a.placement === b.placement;
  return (
    a.placement === b.placement &&
    a.defaultBox.width === b.defaultBox.width &&
    a.defaultBox.height === b.defaultBox.height
  );
}
