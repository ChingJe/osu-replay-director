/**
 * Editing a thumbnail design: a new design in the default style, changing the style (which keeps
 * the user's layers), adding layers with their defaults, and resetting a layer to how it was
 * before it was styled.
 */

import { copyData } from '../field-checks.ts';
import { CLASSIC_THEME } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { THUMBNAIL_TYPE } from '../styles/element-types.ts';
import { defaultOptions, resolveOptions } from '../styles/option-schema.ts';
import { defaultStyleId, resolveStyle } from '../styles/registry.ts';
import type { StyleRegistry, StyleWarning } from '../styles/registry.ts';
import type { ThumbnailDesign, ThumbnailElement, ThumbnailElementType } from './design.ts';
import {
  badgeElement,
  imageElement,
  modsElement,
  rectElement,
  textElement,
} from './element-defaults.ts';

/** The prefix of the ids of the layers. */
const LAYER_PREFIX = 'user-';

/**
 * A design in the default style, with its options at their defaults, without layers, in a copy
 * of `theme` (the classic theme without one).
 */
export function newThumbnailDesign(
  theme: Readonly<ComponentTheme> = CLASSIC_THEME,
): ThumbnailDesign {
  const style = BUILTIN_STYLES.get(defaultStyleId(THUMBNAIL_TYPE))!;
  return {
    styleId: style.id,
    options: defaultOptions(style.options),
    theme: copyData(theme),
    styleHidden: false,
    layers: [],
    fields: {},
  };
}

/**
 * `design` as a layout preset keeps it: the style, its options and the layers (the texts with
 * their tokens), without the values typed in the Data tab. A typed place, miss count, status or
 * caption belongs to the one play it was typed for, and would say that play's facts on another;
 * so does the player's picture and country.
 */
export function withoutPlayValues(design: Readonly<ThumbnailDesign>): ThumbnailDesign {
  const { player: _player, ...kept } = copyData(design);
  return { ...kept, fields: {} };
}

/**
 * `design` drawn in the style `styleId` (whose option values are `options`, its defaults when
 * not given): the layers and the values typed for the tokens stay as they were.
 */
export function applyStyle(
  design: Readonly<ThumbnailDesign>,
  styleId: string,
  options: ThumbnailDesign['options'],
): ThumbnailDesign {
  return { ...copyData(design), styleId, options: copyData(options) };
}

/**
 * `design` in a style `registry` has, with every option of it valid: a style it does not have
 * (a pack that is not installed, a style of another type) is the default's, with the default's
 * options, and an option without a valid value is at its default. The warning says when the
 * style was not there; the design itself when nothing needs changing.
 */
export function resolveThumbnailStyle(
  design: Readonly<ThumbnailDesign>,
  registry: StyleRegistry,
): { design: ThumbnailDesign; warning: StyleWarning | null } {
  const { style, warning } = resolveStyle(registry, THUMBNAIL_TYPE, design.styleId);
  if (style === null) return { design: copyData(design), warning };
  const given = warning === null ? design.options : {};
  const { values } = resolveOptions(style.options, given);
  return { design: { ...copyData(design), styleId: style.id, options: values }, warning };
}

/** A new id for a layer the user adds to `design`. */
export function newElementId(design: Readonly<ThumbnailDesign>): string {
  let highest = 0;
  for (const layer of design.layers) {
    const number = Number(layer.id.slice(LAYER_PREFIX.length));
    if (Number.isInteger(number)) highest = Math.max(highest, number);
  }
  return `${LAYER_PREFIX}${highest + 1}`;
}

/** The kinds of layer the user adds. */
export const ADDABLE_THUMBNAIL_TYPES = ['text', 'image', 'rect', 'badge', 'mods'] as const;
export type AddableThumbnailType = (typeof ADDABLE_THUMBNAIL_TYPES)[number];

/** What each kind of layer is called. */
export const THUMBNAIL_TYPE_NAMES: Readonly<Record<ThumbnailElementType, string>> = Object.freeze({
  text: 'Text',
  rect: 'Rectangle',
  badge: 'Badge',
  mods: 'Mods',
  image: 'Image',
});

/** A new layer of `type` called `name`, as the user adds it about the middle of the canvas. */
export function newElement(type: AddableThumbnailType, id: string, name: string): ThumbnailElement {
  switch (type) {
    case 'text':
      return textElement(id, name, [440, 320, 400], 'New text', { size: 64, align: 'center' });
    case 'rect':
      return rectElement(id, name, [540, 260, 200, 200], {
        fill: { kind: 'solid', colour: 'accent' },
        alpha: 0.85,
        radius: 18,
      });
    case 'badge':
      return badgeElement(id, name, [560, 330, 54], {
        source: 'custom',
        text: 'GG',
        byStatus: false,
      });
    case 'mods':
      return modsElement(id, name, [440, 337, 400, 46], { align: 'center' });
    case 'image':
      return imageElement(id, name, [520, 230, 240, 240], { shape: 'square', border: 0 });
  }
}

/**
 * `element` as it was before it was styled: the defaults of its kind (keeping its place, size,
 * name, text and picture).
 */
export function resetElement(element: Readonly<ThumbnailElement>): ThumbnailElement {
  const fresh = newElement(element.type, element.id, element.name);
  const kept = { x: element.x, y: element.y, w: element.w, h: element.h };
  if (fresh.type === 'image' && element.type === 'image') {
    return { ...fresh, ...kept, source: copyData(element.source) };
  }
  if (fresh.type === 'text' && element.type === 'text') {
    return { ...fresh, ...kept, text: element.text };
  }
  return { ...fresh, ...kept } as ThumbnailElement;
}
