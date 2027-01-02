/**
 * Editing a thumbnail design: a new design in the default style, changing the style (which keeps
 * the user's layers), adding layers with their defaults, and resetting a layer to how it was
 * before it was styled.
 */

import { copyData } from '../field-checks.ts';
import { themeAfterStyleChange } from '../theme/style-themes.ts';
import { ARC_THEME } from '../theme/theme.ts';
import type { ThemeItemId } from '../theme/theme-items.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { BOARD_DATA_KEYS } from '../widgets/board-query.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { themeItemsUsed } from '../style-packs/theme-reads.ts';
import { MODS_SIZE_NEW } from '../style-packs/builtin/thumbnails/mods-size.ts';
import { THUMBNAIL_TYPE } from '../styles/element-types.ts';
import { defaultOptions, resolveOptions } from '../styles/option-schema.ts';
import { defaultStyleId, resolveStyle } from '../styles/registry.ts';
import { shapeOfSize } from '../styles/reference-frame.ts';
import type { StyleRegistry, StyleWarning, StyledOwner } from '../styles/registry.ts';
import { THUMBNAIL_FRAME } from '../thumbnail/design.ts';
import type {
  ThumbnailDesign,
  ThumbnailElement,
  ThumbnailElementType,
} from '../thumbnail/design.ts';
import {
  badgeElement,
  imageElement,
  modsElement,
  rectElement,
  textElement,
} from '../thumbnail/element-defaults.ts';

const THUMBNAIL_SHAPE = shapeOfSize(THUMBNAIL_FRAME);

/** What the style of the thumbnail `design` is resolved by. */
export function thumbnailOwnerOf(
  design: Readonly<Pick<ThumbnailDesign, 'styleId' | 'options'>>,
): StyledOwner {
  return {
    type: THUMBNAIL_TYPE,
    styleId: design.styleId,
    options: design.options,
    shape: THUMBNAIL_SHAPE,
  };
}

/** The key of the option that sets the height of the mods row of a thumbnail style. */
const MODS_SIZE_KEY = 'modsSize';

/** The prefix of the ids of the layers. */
const LAYER_PREFIX = 'user-';

/**
 * A design in the default style, with its options at their defaults (but the height of the mods
 * row, which a new thumbnail writes as 72), without layers, in a copy of `theme` (the Arc theme
 * without one: the default style is Arc's, which draws its text, plates and fonts from the theme).
 */
export function newThumbnailDesign(theme: Readonly<ComponentTheme> = ARC_THEME): ThumbnailDesign {
  const style = BUILTIN_STYLES.get(defaultStyleId(THUMBNAIL_TYPE))!;
  return {
    styleId: style.id,
    options: newThumbnailOptions(style.options),
    theme: copyData(theme),
    styleHidden: false,
    layers: [],
    fields: {},
  };
}

/**
 * The option values a new thumbnail of a style starts with: the defaults, and for a style that has
 * `Mods size` the height of a new thumbnail (72, the name plate's) in place of the 52 a thumbnail
 * that stores none has.
 */
export function newThumbnailOptions(
  specs: Parameters<typeof defaultOptions>[0],
): ThumbnailDesign['options'] {
  const options = defaultOptions(specs);
  return specs.some((spec) => spec.key === MODS_SIZE_KEY)
    ? { ...options, [MODS_SIZE_KEY]: MODS_SIZE_NEW }
    : options;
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

/** `design` with the skin of its mod icons `skinId`, or with text badges for null. */
export function withThumbnailSkin(
  design: Readonly<ThumbnailDesign>,
  skinId: string | null,
): ThumbnailDesign {
  const { skinId: _before, ...rest } = copyData(design);
  return skinId === null ? rest : { ...rest, skinId };
}

/**
 * `design` as a layout preset keeps the skin of its mod icons: by the skin's name (`skinNameOf`
 * gives it; a skin the library has no name for is not kept), never by id.
 */
export function withThumbnailSkinName(
  design: Readonly<ThumbnailDesign>,
  skinNameOf: (skinId: string) => string | null,
): ThumbnailDesign {
  const { skinId, skinName: _name, ...rest } = copyData(design);
  const name = skinId === undefined ? null : skinNameOf(skinId);
  return name === null ? rest : { ...rest, skinName: name };
}

/**
 * A saved thumbnail with the `skinName` it names turned into the `skinId` of the skin of this
 * library that has the name; `missing` is the name when the library has no such skin (the design
 * then has text badges). A saved design never has an id of its own.
 */
export function withThumbnailSkinId(
  design: Readonly<ThumbnailDesign>,
  skinIdOf: (name: string) => string | null,
): { design: ThumbnailDesign; missing: string | null } {
  const { skinName, skinId: _id, ...rest } = copyData(design);
  if (skinName === undefined) return { design: rest, missing: null };
  const skinId = skinIdOf(skinName);
  return skinId === null
    ? { design: rest, missing: skinName }
    : { design: { ...rest, skinId }, missing: null };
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
 * `options` with the board data of `before` (what the thumbnail ranks the play by, how many scores
 * and which mods): they are the thumbnail's data, not its look, so a new style and "Reset options"
 * keep them.
 */
export function keepingBoardData(
  options: ThumbnailDesign['options'],
  before: ThumbnailDesign['options'],
): ThumbnailDesign['options'] {
  const kept = { ...options };
  for (const key of BOARD_DATA_KEYS) {
    const value = before[key];
    if (value !== undefined && key in options) kept[key] = value;
  }
  return kept;
}

/**
 * `design` changed to the style `styleId` of `registry`: the options are the style's defaults (the
 * board data stays), the layers and the typed values stay, and a style of a look (`LOOK_IDS`)
 * brings the look's theme when the design's own theme is unedited (see `themeAfterStyleChange`).
 * `design` itself when the registry has no such style.
 */
export function switchThumbnailStyle(
  design: Readonly<ThumbnailDesign>,
  styleId: string,
  registry: StyleRegistry,
): ThumbnailDesign {
  const style = registry.get(styleId);
  if (style === undefined || style.type !== THUMBNAIL_TYPE) return copyData(design);
  const options = keepingBoardData(defaultOptions(style.options), design.options);
  const changed = applyStyle(design, styleId, options);
  // The style the design already has changes nothing of its theme.
  if (design.styleId === styleId) return changed;
  return { ...changed, theme: themeAfterStyleChange(changed.theme, styleId) };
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
  const { style, warning } = resolveStyle(
    registry,
    THUMBNAIL_TYPE,
    design.styleId,
    thumbnailOwnerOf(design),
  );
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

/**
 * The items of its own theme the thumbnail's style reads (see `themeItemsUsed`): the rows of the
 * Theme section that change what is drawn. A style that is not installed is drawn in the default
 * one, with that one's own options. An item that is not in it can be set all the same.
 */
export function themeItemsUsedByThumbnail(
  design: Readonly<ThumbnailDesign>,
  registry: StyleRegistry,
): ReadonlySet<ThemeItemId> {
  const { style, warning } = resolveStyle(
    registry,
    THUMBNAIL_TYPE,
    design.styleId,
    thumbnailOwnerOf(design),
  );
  if (style === null) return new Set();
  return themeItemsUsed(
    style,
    resolveOptions(style.options, warning === null ? design.options : {}).values,
  );
}
