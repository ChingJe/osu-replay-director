/**
 * The strict check of a thumbnail design (a style profile's thumbnail part, a project kept in
 * the page's storage) and of a thumbnail's data source. Designs come from other people, so
 * nothing is filled in or clamped: a design is accepted only with exactly the fields of its
 * elements, every number finite and in range, every text within its limit and every colour
 * `#rrggbb` or `accent`; the first wrong field is reported by its path.
 */

import { SHA256_HEX } from '../asset-refs.ts';
import type { AssetRef, AssetType } from '../asset-refs.ts';
import {
  HEX_COLOUR,
  boolean,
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
import { tokensFor } from '../text-template.ts';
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
import type { Range } from './ranges.ts';

const ELEMENT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const TEMPLATE_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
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
    case 'bg':
      if (fields.source !== 'beatmap') picture(fields.source, at('source'));
      boolean(fields.vignette, at('vignette'));
      return;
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
  bg: ['source', 'dim', 'blur', 'zoom', 'vignette'],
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
  const id = pattern(fields.id, `${path}.id`, ELEMENT_ID, 'an id of a-z, 0-9 and -');
  text(fields.name, `${path}.name`, THUMBNAIL_LIMITS.name);
  numbers(fields, path, BOX_RANGES);
  boolean(fields.hidden, `${path}.hidden`);
  boolean(fields.locked, `${path}.locked`);
  checkKind(fields, path);
  return id;
}

/**
 * Throws `Invalid` at the first field of `value` that is not a field of a `ThumbnailDesign`:
 * at most {@link THUMBNAIL_LIMITS.elements} elements with distinct ids, a background only as
 * the first, and manual values only for the thumbnail's tokens.
 */
export function checkThumbnailDesign(value: unknown, path: string): void {
  const fields = object(value, path, ['templateId', 'elements', 'fields']);
  pattern(fields.templateId, `${path}.templateId`, TEMPLATE_ID, 'a template id');
  const elements = list(fields.elements, `${path}.elements`, THUMBNAIL_LIMITS.elements);
  const ids = new Set<string>();
  for (const [index, element] of elements.entries()) {
    const at = `${path}.elements[${index}]`;
    const id = checkElement(element, at);
    if (ids.has(id)) fail(`${at}.id`, 'an id no other element has');
    ids.add(id);
    if ((element as Fields).type === 'bg' && index !== 0) fail(`${at}.type`, 'bg only first');
  }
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
 * page): its template id when it is one, the elements that pass on their own (the first of each
 * id, a background only first, up to the limit) and the fields that do; null when `value` is no
 * design at all. `dropped` counts the elements and fields left out.
 */
export function keptThumbnailDesign(
  value: unknown,
): { design: ThumbnailDesign; dropped: number } | null {
  if (typeof value !== 'object' || value === null) return null;
  const stored = value as Fields;
  if (!Array.isArray(stored.elements)) return null;
  const templateId =
    typeof stored.templateId === 'string' && TEMPLATE_ID.test(stored.templateId)
      ? stored.templateId
      : 'bold';
  const elements: ThumbnailElement[] = [];
  const ids = new Set<string>();
  let dropped = 0;
  for (const element of stored.elements as unknown[]) {
    const id =
      firstProblem(() => checkElement(element, 'element')) === null
        ? (element as ThumbnailElement).id
        : null;
    const misplaced = (element as Fields | null)?.type === 'bg' && elements.length > 0;
    if (id === null || ids.has(id) || misplaced || elements.length >= THUMBNAIL_LIMITS.elements) {
      dropped++;
      continue;
    }
    ids.add(id);
    elements.push(element as ThumbnailElement);
  }
  const fields: ThumbnailDesign['fields'] = {};
  const entries =
    typeof stored.fields === 'object' && stored.fields !== null && !Array.isArray(stored.fields)
      ? Object.entries(stored.fields)
      : [];
  for (const [token, source] of entries) {
    const alone = { templateId, elements: [], fields: { [token]: source } };
    if (firstProblem(() => checkThumbnailDesign(alone, 'design')) === null) {
      (fields as Record<string, unknown>)[token] = source;
    } else {
      dropped++;
    }
  }
  return { design: { templateId, elements, fields }, dropped };
}

/** The pictures of the asset folder `design` shows, in the order of its elements. */
function pictures(design: Readonly<ThumbnailDesign> | undefined): AssetRef[] {
  const found: AssetRef[] = [];
  for (const element of design?.elements ?? []) {
    if ((element.type === 'bg' || element.type === 'image') && typeof element.source !== 'string') {
      found.push(element.source);
    }
  }
  return found;
}

/**
 * The files of the asset folder `design` shows, each with the kinds it may be: the kind each
 * element names it as (a file named as two kinds can be neither).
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

/** The hashes of the files of the asset folder `design` shows. */
export function thumbnailAssetHashes(design: Readonly<ThumbnailDesign> | undefined): Set<string> {
  return new Set(pictures(design).map((picture) => picture.sha256));
}
