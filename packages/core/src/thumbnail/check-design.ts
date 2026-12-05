/**
 * The strict check of a thumbnail design (a layout preset's thumbnail part, a project kept in
 * the page's storage) and of a thumbnail's data source. Designs come from other people, so
 * nothing is filled in or clamped: a design is accepted only with exactly the fields of its
 * layers, every number finite and in range, every text within its limit and every colour
 * `#rrggbb` or `accent`; the first wrong field is reported by its path.
 */

import { SHA256_HEX } from '../asset-refs.ts';
import { checkLibraryId } from '../export/check-job-parts.ts';
import { SKIN_NAME_LENGTH } from '../layout-presets/skin-name-length.ts';
import type { AssetRef, AssetType } from '../asset-refs.ts';
import {
  HEX_COLOUR,
  boolean,
  copyData,
  fail,
  firstProblem,
  list,
  number,
  object,
  oneOf,
  pattern,
  record,
  text,
} from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';
import { checkKnownOptionValues, checkOptionShape } from '../styles/option-schema.ts';
import { checkPlayerOverrides, playerPictures } from '../styles/player-overrides.ts';
import { STYLE_ID, defaultStyleId, styleIdType } from '../styles/registry.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { tokensFor } from '../text-template.ts';
import { checkComponentTheme } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import {
  BADGE_SOURCES,
  FILL_DIRECTIONS,
  IMAGE_SHAPES,
  TEXT_ALIGNS,
  THUMBNAIL_FONTS,
  THUMBNAIL_IMAGE_TYPES,
  THUMBNAIL_LIMITS,
  THUMBNAIL_WEIGHTS,
} from './design.ts';
import type { ThumbnailDesign, ThumbnailElement } from './design.ts';
import { BOX_RANGES, KIND_RANGES, TEXT_STYLE_RANGES } from './ranges.ts';
import { THUMBNAIL_TYPE } from '../styles/element-types.ts';
import type { Range } from './ranges.ts';

const LAYER_ID = /^user-[0-9]{1,6}$/;
const BASE_KEYS = ['id', 'type', 'name', 'x', 'y', 'w', 'h', 'rotation', 'hidden', 'locked'];

function colour(value: unknown, path: string): void {
  if (value !== 'accent' && (typeof value !== 'string' || !HEX_COLOUR.test(value))) {
    fail(path, 'accent or a colour #rrggbb in lower case');
  }
}

function fill(value: unknown, path: string): void {
  const kind = (value as Fields | null)?.kind;
  if (kind === 'gradient') {
    const fields = object(value, path, ['kind', 'from', 'to', 'direction']);
    colour(fields.from, `${path}.from`);
    colour(fields.to, `${path}.to`);
    oneOf(fields.direction, `${path}.direction`, FILL_DIRECTIONS);
    return;
  }
  const fields = object(value, path, ['kind', 'colour']);
  if (fields.kind !== 'solid') fail(`${path}.kind`, 'one of solid, gradient');
  colour(fields.colour, `${path}.colour`);
}

/** A picture of the asset folder, of a kind a thumbnail draws. */
function picture(value: unknown, path: string): void {
  const fields = object(value, path, ['sha256', 'type', 'name']);
  pattern(fields.sha256, `${path}.sha256`, SHA256_HEX, 'a SHA-256 in lower-case hex');
  oneOf(fields.type, `${path}.type`, THUMBNAIL_IMAGE_TYPES);
  text(fields.name, `${path}.name`, 255);
}

/** Each number of `fields` that `ranges` names, within its range. */
function numbers(
  fields: Fields,
  path: string,
  ranges: Readonly<Partial<Record<string, Range>>>,
): void {
  for (const [key, range] of Object.entries(ranges)) {
    if (range !== undefined) number(fields[key], `${path}.${key}`, range[0], range[1]);
  }
}

function textStyle(value: unknown, path: string): void {
  const fields = object(value, path, [
    'font',
    'weight',
    'size',
    'italic',
    'uppercase',
    'align',
    'tracking',
    'fit',
    'fill',
    'outline',
    'outlineColour',
    'glow',
    'glowColour',
    'shadow',
    'shadowColour',
    'shadowAlpha',
    'shadowDistance',
    'shadowBlur',
    'plate',
    'plateColour',
    'plateAlpha',
    'plateRadius',
    'platePadding',
  ]);
  const at = (key: string) => `${path}.${key}`;
  oneOf(fields.font, at('font'), THUMBNAIL_FONTS);
  oneOf(fields.weight, at('weight'), THUMBNAIL_WEIGHTS);
  numbers(fields, path, TEXT_STYLE_RANGES);
  for (const key of ['italic', 'uppercase', 'fit', 'shadow', 'plate'])
    boolean(fields[key], at(key));
  oneOf(fields.align, at('align'), TEXT_ALIGNS);
  fill(fields.fill, at('fill'));
  for (const key of ['outlineColour', 'glowColour', 'shadowColour', 'plateColour']) {
    colour(fields[key], at(key));
  }
}

/** The fields of one kind of element besides those every element has. */
function checkKind(fields: Fields, path: string): void {
  const at = (key: string) => `${path}.${key}`;
  numbers(fields, path, KIND_RANGES[fields.type as ThumbnailElement['type']]);
  switch (fields.type) {
    case 'text':
      text(fields.text, at('text'), THUMBNAIL_LIMITS.text, 0);
      textStyle(fields.style, at('style'));
      return;
    case 'rect':
      fill(fields.fill, at('fill'));
      colour(fields.outlineColour, at('outlineColour'));
      return;
    case 'badge':
      oneOf(fields.source, at('source'), BADGE_SOURCES);
      text(fields.text, at('text'), THUMBNAIL_LIMITS.badgeText, 0);
      boolean(fields.byStatus, at('byStatus'));
      colour(fields.colour, at('colour'));
      colour(fields.textColour, at('textColour'));
      oneOf(fields.font, at('font'), THUMBNAIL_FONTS);
      return;
    case 'mods':
      oneOf(fields.style, at('style'), ['filled', 'outline']);
      boolean(fields.showNM, at('showNM'));
      oneOf(fields.align, at('align'), TEXT_ALIGNS);
      return;
    case 'image':
      if (fields.source !== 'avatar') picture(fields.source, at('source'));
      oneOf(fields.shape, at('shape'), IMAGE_SHAPES);
      colour(fields.borderColour, at('borderColour'));
      return;
  }
}

/** The keys of each kind of element besides those every element has. */
const KIND_KEYS: Readonly<Record<ThumbnailElement['type'], readonly string[]>> = {
  text: ['text', 'style'],
  rect: ['fill', 'alpha', 'radius', 'outline', 'outlineColour'],
  badge: ['source', 'text', 'byStatus', 'colour', 'textColour', 'radius', 'glow', 'font'],
  mods: ['style', 'gap', 'showNM', 'align'],
  image: ['source', 'shape', 'radius', 'border', 'borderColour', 'alpha'],
};

function checkElement(value: unknown, path: string): string {
  const type = oneOf(
    (value as Fields | null)?.type,
    `${path}.type`,
    Object.keys(KIND_KEYS) as ThumbnailElement['type'][],
  );
  const fields = object(value, path, [...BASE_KEYS, ...KIND_KEYS[type]]);
  const id = pattern(fields.id, `${path}.id`, LAYER_ID, 'an id of user- and a number');
  text(fields.name, `${path}.name`, THUMBNAIL_LIMITS.name);
  numbers(fields, path, BOX_RANGES);
  boolean(fields.hidden, `${path}.hidden`);
  boolean(fields.locked, `${path}.locked`);
  checkKind(fields, path);
  return id;
}

/** Throws `Invalid` at the first field of `value` that is not the thumbnail's player values (a picture and a country). */
function checkThumbnailPlayer(value: unknown, path: string): void {
  checkPlayerOverrides(value, path);
  for (const key of Object.keys(value as object)) {
    if (key !== 'avatar' && key !== 'country')
      fail(path, 'an object with the fields avatar, country');
  }
}

/**
 * Throws `Invalid` at the first field of `value` that is not a field of a `ThumbnailDesign`: a
 * style id of the thumbnail type with the shape of its option values (checked against the style's
 * own options when `registry` knows it: one it does not know is a pack that is not installed
 * here), a flag, at most {@link THUMBNAIL_LIMITS.layers} layers with distinct ids, and manual
 * values only for the thumbnail's tokens.
 */
export function checkThumbnailDesign(
  value: unknown,
  path: string,
  registry?: StyleRegistry,
  named = false,
): void {
  const fields = object(
    value,
    path,
    ['styleId', 'options', 'theme', 'styleHidden', 'layers', 'fields'],
    ['player', named ? 'skinName' : 'skinId'],
  );
  if (fields.skinName !== undefined) text(fields.skinName, `${path}.skinName`, SKIN_NAME_LENGTH, 1);
  if (fields.skinId !== undefined) checkLibraryId(fields.skinId, `${path}.skinId`);
  const styleId = pattern(fields.styleId, `${path}.styleId`, STYLE_ID, 'a style id');
  if (styleIdType(styleId) !== THUMBNAIL_TYPE) fail(`${path}.styleId`, 'a style of a thumbnail');
  checkOptionShape(fields.options, `${path}.options`);
  checkKnownOptionValues(
    registry?.get(styleId)?.options,
    fields.options as Record<string, unknown>,
    `${path}.options`,
  );
  checkComponentTheme(fields.theme, `${path}.theme`);
  boolean(fields.styleHidden, `${path}.styleHidden`);
  const layers = list(fields.layers, `${path}.layers`, THUMBNAIL_LIMITS.layers);
  const ids = new Set<string>();
  for (const [index, layer] of layers.entries()) {
    const at = `${path}.layers[${index}]`;
    const id = checkElement(layer, at);
    if (ids.has(id)) fail(`${at}.id`, 'an id no other layer has');
    ids.add(id);
  }
  if (fields.player !== undefined) checkThumbnailPlayer(fields.player, `${path}.player`);
  const tokens = tokensFor('thumbnail');
  const sources = record(
    fields.fields,
    `${path}.fields`,
    tokens.length,
    /^[a-z_]{1,16}$/,
    'thumbnail tokens',
  );
  for (const [token, source] of Object.entries(sources)) {
    const at = `${path}.fields.${token}`;
    if (!(tokens as string[]).includes(token)) fail(`${path}.fields`, 'keyed by thumbnail tokens');
    if ((source as Fields | null)?.kind === 'manual') {
      const manual = object(source, at, ['kind', 'value']);
      text(manual.value, `${at}.value`, THUMBNAIL_LIMITS.manualValue, 0);
    } else {
      const named = object(source, at, ['kind']);
      if (named.kind !== 'source') fail(`${at}.kind`, 'one of source, manual');
    }
  }
}

/**
 * What can be kept of a design that does not pass the check (one kept by an older or damaged
 * page): its style when it is a thumbnail style's id (the default's otherwise, with the default's
 * options: another style's options mean nothing there), its options when they are of the right
 * shape, its theme when it passes (`fallbackTheme`'s copy otherwise), the layers that pass on their
 * own (the first of each id, up to the limit) and the fields that do; null when `value` is no
 * design at all. `dropped` counts what is left out.
 */
export function keptThumbnailDesign(
  value: unknown,
  fallbackTheme: Readonly<ComponentTheme>,
): { design: ThumbnailDesign; dropped: number } | null {
  if (typeof value !== 'object' || value === null) return null;
  const stored = value as Fields;
  if (!Array.isArray(stored.layers)) return null;
  let dropped = 0;
  const styleOk =
    typeof stored.styleId === 'string' &&
    STYLE_ID.test(stored.styleId) &&
    styleIdType(stored.styleId) === THUMBNAIL_TYPE;
  const styleId = styleOk ? (stored.styleId as string) : defaultStyleId(THUMBNAIL_TYPE);
  let options: ThumbnailDesign['options'] = {};
  if (styleOk && firstProblem(() => checkOptionShape(stored.options, 'options')) === null) {
    options = stored.options as ThumbnailDesign['options'];
  } else if (styleOk) {
    dropped++;
  }
  let theme: ComponentTheme = copyData(fallbackTheme);
  if (firstProblem(() => checkComponentTheme(stored.theme, 'theme')) === null) {
    theme = stored.theme as ComponentTheme;
  } else {
    dropped++;
  }
  const layers: ThumbnailElement[] = [];
  const ids = new Set<string>();
  for (const layer of stored.layers as unknown[]) {
    const id =
      firstProblem(() => checkElement(layer, 'layer')) === null
        ? (layer as ThumbnailElement).id
        : null;
    if (id === null || ids.has(id) || layers.length >= THUMBNAIL_LIMITS.layers) {
      dropped++;
      continue;
    }
    ids.add(id);
    layers.push(layer as ThumbnailElement);
  }
  const fields: ThumbnailDesign['fields'] = {};
  const entries =
    typeof stored.fields === 'object' && stored.fields !== null && !Array.isArray(stored.fields)
      ? Object.entries(stored.fields)
      : [];
  for (const [token, source] of entries) {
    const alone = {
      styleId,
      options: {},
      theme,
      styleHidden: false,
      layers: [],
      fields: { [token]: source },
    };
    if (firstProblem(() => checkThumbnailDesign(alone, 'design')) === null) {
      (fields as Record<string, unknown>)[token] = source;
    } else {
      dropped++;
    }
  }
  const kept: ThumbnailDesign = {
    styleId,
    options,
    theme,
    styleHidden: stored.styleHidden === true,
    layers,
    fields,
  };
  if (stored.skinId !== undefined) {
    if (firstProblem(() => checkLibraryId(stored.skinId, 'skinId')) === null) {
      kept.skinId = stored.skinId as string;
    } else {
      dropped++;
    }
  }
  if (stored.player !== undefined) {
    if (firstProblem(() => checkThumbnailPlayer(stored.player, 'player')) === null) {
      kept.player = stored.player as NonNullable<ThumbnailDesign['player']>;
    } else {
      dropped++;
    }
  }
  return { design: kept, dropped };
}

/** The pictures of the asset folder the layers of `design` and its player picture show, in their order. */
function pictures(design: Readonly<ThumbnailDesign> | undefined): AssetRef[] {
  const found: AssetRef[] = [];
  for (const layer of design?.layers ?? []) {
    if (layer.type === 'image' && typeof layer.source !== 'string') found.push(layer.source);
  }
  return [...found, ...playerPictures(design?.player)];
}

/**
 * The files of the asset folder the layers of `design` show, each with the kinds it may be: the
 * kind each layer names it as (a file named as two kinds can be neither).
 */
export function thumbnailAssetTypes(
  design: Readonly<ThumbnailDesign> | undefined,
): Map<string, readonly AssetType[]> {
  const types = new Map<string, readonly AssetType[]>();
  for (const { sha256, type } of pictures(design)) {
    const before = types.get(sha256);
    types.set(sha256, before === undefined ? [type] : before.filter((entry) => entry === type));
  }
  return types;
}

/** The hashes of the files of the asset folder the layers of `design` show. */
export function thumbnailAssetHashes(design: Readonly<ThumbnailDesign> | undefined): Set<string> {
  return new Set(pictures(design).map((picture) => picture.sha256));
}
