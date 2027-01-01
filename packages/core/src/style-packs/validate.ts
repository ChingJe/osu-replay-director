/**
 * Validates a style pack: its `style.json` and the names of the files beside it. One pass
 * finds every problem, each with its place (`root[2].text`, `params[0].default`), and the
 * install lists them all (up to {@link STYLE_PACK_LIMITS.errors}). A pack with any problem is
 * not installed at all. When it is sound, the result holds what the application derives from
 * it: what it needs, and the values and events it reads.
 *
 * The checks follow the format: the shape of every object (unknown keys are refused), the
 * identity (`id` and `type` agree, the namespace `builtin` is the application's), parameters,
 * variables (no loops), images and fonts (every one used, none missing), the frame and its
 * animations, and the limits on size and cost. Reading the files themselves (decoding images,
 * loading fonts) is the installer's.
 */

import { ELEMENT_TYPES, THUMBNAIL_TYPE } from '../styles/element-types.ts';
import type { StyledType } from '../styles/element-types.ts';
import { isPlainObject } from '../field-checks.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { STYLE_ID } from '../styles/registry.ts';
import type { StyleNeed, StyleReads } from '../styles/registry.ts';
import { FONT_IDS, FONT_ROLES } from '../theme/theme.ts';
import { isSceneType } from './catalogue.ts';
import { FONT_FILE, IMAGE_FILE } from './archive.ts';
import { STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';
import { PackContext } from './pack-context.ts';
import type { StylePackError } from './pack-context.ts';
import { orderedNeeds } from './check-scope.ts';
import {
  FORMAT_VERSION_5,
  FORMAT_VERSION_6,
  STYLE_PACK_FORMAT,
  STYLE_PACK_FORMAT_VERSION,
} from './types.ts';
import type { StylePackManifest } from './types.ts';
import { checkKeyframes } from './validate-keyframes.ts';
import { checkRoot } from './validate-nodes.ts';
import { checkFollow } from './validate-follow.ts';
import { checkEnabledIf, checkParams, registerParams } from './validate-params.ts';
import { checkScene, checkSceneExit } from './validate-scene.ts';
import { checkThumbnail } from './validate-thumbnail.ts';

/** The element types a pack can style: not the playfield and videos, which are drawn by the program. */
export const PACK_TYPES: readonly StyledType[] = [
  ...ELEMENT_TYPES.filter((type) => type !== 'playfield' && type !== 'video'),
  ...SCENE_KINDS,
  THUMBNAIL_TYPE,
];

const TOP_KEYS = [
  '$schema',
  'format',
  'formatVersion',
  'id',
  'type',
  'name',
  'version',
  'author',
  'license',
  'description',
  'notice',
  'orientation',
  'plays',
  'box',
  'place',
  'scene',
  'follow',
  'params',
  'vars',
  'assets',
  'fonts',
  'keyframes',
  'root',
];

const SEMVER = /^\d+\.\d+\.\d+$/;
const NAME_KEY = /^[a-z][a-z0-9-]{0,31}$/;
const VAR_NAME = /^[a-z][a-zA-Z0-9]{0,31}$/;
/** The files a pack may hold besides its images and fonts. */
const OTHER_FILES = ['style.json', 'LICENSE.txt', 'preview.png'];

/** A sound pack, and what the application derives from it. */
export interface ValidatedStylePack {
  manifest: StylePackManifest;
  /** What the application must load to draw it, derived from the values and events it reads. */
  needs: StyleNeed[];
  /** Every value the pack reads, sorted. */
  values: string[];
  /** Every event it reacts to or measures, sorted. */
  events: string[];
  /** What it reads of the items of its lists. */
  reads: StyleReads;
}

export type StylePackResult =
  { ok: true; pack: ValidatedStylePack } | { ok: false; errors: StylePackError[]; omitted: number };

export interface ValidateOptions {
  /**
   * Accept an id of the `builtin` namespace (the application's own packs, in tests). It opens
   * nothing else: those packs are held to every check a pack of anyone is.
   */
  allowBuiltin?: boolean;
  /**
   * How many problems to list; the rest are counted in `omitted`. An install lists
   * {@link STYLE_PACK_LIMITS.errors}; a check of a folder on the command line lists them all.
   */
  maxErrors?: number;
}

function boundedText(
  context: PackContext,
  path: string,
  value: unknown,
  max: number,
  required: boolean,
): void {
  if (value === undefined && !required) return;
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
    context.report(path, `must be a text of 1 to ${max} characters`);
  }
}

function checkIdentity(
  context: PackContext,
  json: Record<string, unknown>,
  options: ValidateOptions,
): void {
  if (json.format !== STYLE_PACK_FORMAT) {
    context.report('format', `must be "${STYLE_PACK_FORMAT}"`);
  }
  // A version later than the program's never gets here (see `checkedPack`).
  if (context.formatVersion === null) {
    context.report('formatVersion', 'must be a whole number from 1');
  }
  const { id, type } = json;
  if (typeof id !== 'string' || !STYLE_ID.test(id)) {
    context.report('id', 'must look like namespace:type.name (for example mine:health.slim)');
  } else {
    if (id.startsWith('builtin:') && options.allowBuiltin !== true) {
      context.report('id', 'the namespace "builtin" belongs to the application');
    }
    const idType = id.slice(id.indexOf(':') + 1, id.indexOf('.'));
    if (typeof type === 'string' && idType !== type) {
      context.report('type', `is "${type}", but the id says "${idType}"`);
    }
  }
  if (typeof type !== 'string' || !(PACK_TYPES as readonly string[]).includes(type)) {
    context.report(
      'type',
      type === 'video' || type === 'playfield'
        ? `"${type}" elements cannot be styled by a pack`
        : `must be one of ${PACK_TYPES.join(', ')}`,
    );
  } else if (type === 'character' || type === 'comparison') {
    context.has('type', FORMAT_VERSION_6);
  }
  boundedText(context, 'name', json.name, STYLE_PACK_LIMITS.nameChars, true);
  if (typeof json.version !== 'string' || !SEMVER.test(json.version)) {
    context.report('version', 'must be a version such as 1.0.0');
  }
  boundedText(context, 'author', json.author, STYLE_PACK_LIMITS.authorChars, true);
  boundedText(context, 'license', json.license, STYLE_PACK_LIMITS.licenseChars, true);
  boundedText(context, 'description', json.description, STYLE_PACK_LIMITS.descriptionChars, false);
  boundedText(context, 'notice', json.notice, STYLE_PACK_LIMITS.noticeChars, false);
  if (json.$schema !== undefined && typeof json.$schema !== 'string') {
    context.report('$schema', 'must be a text');
  }
}

function checkOrientation(context: PackContext, json: Record<string, unknown>): void {
  if (!Object.hasOwn(json, 'orientation') || !context.has('orientation', FORMAT_VERSION_5)) return;
  if (json.orientation !== 'vertical') {
    context.report(
      'orientation',
      'must be "vertical"; a style made for horizontal videos leaves it out',
    );
  } else if (context.elementType === THUMBNAIL_TYPE) {
    context.report('orientation', 'is not for a thumbnail, which is always horizontal');
  }
}

function checkPlays(context: PackContext, json: Record<string, unknown>): void {
  if (!Object.hasOwn(json, 'plays') || !context.has('plays', FORMAT_VERSION_6)) return;
  if (!isSceneType(context.elementType)) {
    context.report('plays', 'is only for a card: an element that shows two plays is a comparison');
  } else if (json.plays === 2) {
    context.twoPlays = true;
  } else {
    context.report('plays', 'must be 2; a card of one play leaves it out');
  }
}

function checkBox(context: PackContext, json: Record<string, unknown>): void {
  const { box, place } = json;
  if (!isPlainObject(box)) {
    context.report('box', 'must be { width, height }');
  } else {
    for (const key of Object.keys(box)) {
      if (!['width', 'height', 'resize', 'minWidth', 'minHeight'].includes(key)) {
        context.report(`box.${key}`, 'is not a property of box');
      }
    }
    const sides = [
      ['width', STYLE_PACK_LIMITS.boxWidth],
      ['height', STYLE_PACK_LIMITS.boxHeight],
    ] as const;
    for (const [key, max] of sides) {
      const value = box[key];
      if (typeof value !== 'number' || !(value > 0) || value > max) {
        context.report(`box.${key}`, `must be a number above 0 and at most ${max}`);
      }
    }
    if (box.resize !== undefined && box.resize !== 'scale' && box.resize !== 'fill') {
      context.report('box.resize', 'must be scale or fill');
    }
    for (const key of ['minWidth', 'minHeight']) {
      const value = box[key];
      if (value === undefined) continue;
      if (box.resize !== 'fill') context.report(`box.${key}`, 'is only for resize "fill"');
      else if (typeof value !== 'number' || !(value >= 1))
        context.report(`box.${key}`, 'must be a number from 1');
    }
  }
  if (!isPlainObject(place) || Object.keys(place).some((key) => key !== 'x' && key !== 'y')) {
    context.report('place', 'must be { x, y }');
  } else {
    for (const key of ['x', 'y']) {
      if (typeof place[key] !== 'number' || !Number.isFinite(place[key])) {
        context.report(`place.${key}`, 'must be a number');
      }
    }
  }
}

function checkVars(context: PackContext, vars: unknown): void {
  if (vars === undefined) return;
  if (!isPlainObject(vars) || Object.keys(vars).length > STYLE_PACK_LIMITS.vars) {
    context.report('vars', `must be an object of at most ${STYLE_PACK_LIMITS.vars} expressions`);
    return;
  }
  for (const [name, source] of Object.entries(vars)) {
    if (!VAR_NAME.test(name)) {
      context.report(
        `vars.${name}`,
        'is not a name (letters and digits, starting with a lower-case letter)',
      );
    } else if (typeof source !== 'string') {
      context.report(`vars.${name}`, 'must be an expression written as a text');
    } else {
      context.varSources.set(name, source);
    }
  }
}

/** Registers the images and fonts (ids only) and checks their entries. */
function checkFiles(
  context: PackContext,
  json: Record<string, unknown>,
  fileNames: readonly string[],
): { images: Map<string, string>; fonts: Map<string, string> } {
  const present = new Set(fileNames);
  const images = new Map<string, string>();
  const fonts = new Map<string, string>();
  const { assets, fonts: fontEntries } = json;
  if (assets !== undefined) {
    if (!isPlainObject(assets) || Object.keys(assets).length > STYLE_PACK_LIMITS.images) {
      context.report('assets', `must be an object of at most ${STYLE_PACK_LIMITS.images} images`);
    } else {
      for (const [id, entry] of Object.entries(assets)) {
        checkAsset(context, id, entry, present, images);
      }
    }
  }
  if (fontEntries !== undefined) {
    if (!isPlainObject(fontEntries) || Object.keys(fontEntries).length > STYLE_PACK_LIMITS.fonts) {
      context.report('fonts', `must be an object of at most ${STYLE_PACK_LIMITS.fonts} fonts`);
    } else {
      for (const [id, entry] of Object.entries(fontEntries)) {
        checkFont(context, id, entry, present, fonts);
      }
    }
  }
  return { images, fonts };
}

function checkAsset(
  context: PackContext,
  id: string,
  entry: unknown,
  present: ReadonlySet<string>,
  images: Map<string, string>,
): void {
  const path = `assets.${id}`;
  context.assetIds.add(id);
  if (!NAME_KEY.test(id))
    context.report(path, 'is not a name (lower-case letters, digits and dashes)');
  if (!isPlainObject(entry) || typeof entry.file !== 'string') {
    context.report(path, 'must be { file }');
    return;
  }
  for (const key of Object.keys(entry)) {
    if (key !== 'file' && key !== 'slice')
      context.report(`${path}.${key}`, 'is not a property of an image');
  }
  if (!IMAGE_FILE.test(entry.file)) {
    context.report(`${path}.file`, 'must be images/<name>.png, .webp or .jpg inside the pack');
  } else if (!present.has(entry.file)) {
    context.report(`${path}.file`, `${entry.file} is not in the pack`);
  } else {
    const other = images.get(entry.file);
    if (other !== undefined) context.report(`${path}.file`, `is the same file as assets.${other}`);
    images.set(entry.file, id);
  }
  const { slice } = entry;
  if (
    slice !== undefined &&
    !(
      Array.isArray(slice) &&
      slice.length === 4 &&
      slice.every((side) => typeof side === 'number' && Number.isFinite(side) && side >= 0)
    )
  ) {
    context.report(`${path}.slice`, 'must be [top, right, bottom, left], pixels of the picture');
  }
}

function checkFont(
  context: PackContext,
  id: string,
  entry: unknown,
  present: ReadonlySet<string>,
  fonts: Map<string, string>,
): void {
  const path = `fonts.${id}`;
  context.fontIds.add(id);
  if (!NAME_KEY.test(id))
    context.report(path, 'is not a name (lower-case letters, digits and dashes)');
  if (
    (FONT_IDS as readonly string[]).includes(id) ||
    (FONT_ROLES as readonly string[]).includes(id)
  ) {
    context.report(path, `"${id}" is the name of a font the program has`);
  }
  if (!isPlainObject(entry) || typeof entry.file !== 'string') {
    context.report(path, 'must be { file, family, license }');
    return;
  }
  for (const key of Object.keys(entry)) {
    if (!['file', 'family', 'weight', 'style', 'license'].includes(key)) {
      context.report(`${path}.${key}`, 'is not a property of a font');
    }
  }
  if (!FONT_FILE.test(entry.file)) {
    context.report(`${path}.file`, 'must be fonts/<name>.woff2, .ttf or .otf inside the pack');
  } else if (!present.has(entry.file)) {
    context.report(`${path}.file`, `${entry.file} is not in the pack`);
  } else {
    const other = fonts.get(entry.file);
    if (other !== undefined) context.report(`${path}.file`, `is the same file as fonts.${other}`);
    fonts.set(entry.file, id);
  }
  boundedText(context, `${path}.family`, entry.family, 80, true);
  boundedText(context, `${path}.license`, entry.license, STYLE_PACK_LIMITS.licenseChars, true);
  const { weight } = entry;
  if (
    weight !== undefined &&
    !(typeof weight === 'number' && Number.isInteger(weight) && weight >= 100 && weight <= 900)
  ) {
    context.report(`${path}.weight`, 'must be a whole number from 100 to 900');
  }
  if (entry.style !== undefined && entry.style !== 'normal' && entry.style !== 'italic') {
    context.report(`${path}.style`, 'must be normal or italic');
  }
}

function checkKeyframeNames(context: PackContext, keyframes: unknown): void {
  if (keyframes === undefined) return;
  if (!isPlainObject(keyframes) || Object.keys(keyframes).length > STYLE_PACK_LIMITS.keyframeSets) {
    context.report(
      'keyframes',
      `must be an object of at most ${STYLE_PACK_LIMITS.keyframeSets} sets`,
    );
    return;
  }
  for (const [name, frames] of Object.entries(keyframes)) {
    context.keyframeNames.add(name);
    if (!NAME_KEY.test(name))
      context.report(`keyframes.${name}`, 'is not a name (lower-case letters, digits and dashes)');
    if (!isPlainObject(frames))
      context.report(`keyframes.${name}`, 'must be an object of percentages');
  }
}

/** `version` when it is a format version (a whole number from 1), else null. */
function formatVersionOf(version: unknown): number | null {
  return typeof version === 'number' && Number.isInteger(version) && version >= 1 ? version : null;
}

/** What the pack reads that its `formatVersion` does not have yet. */
function checkVersionFor(context: PackContext): void {
  const version = context.formatVersion;
  if (version === null) return;
  for (const [name, since] of context.usage.since) {
    if (version < since) {
      context.report(
        'formatVersion',
        `reads ${name}, which needs formatVersion ${since} or later (this pack says ${version})`,
      );
    }
  }
}

/** What in the pack is unused: images and fonts nothing refers to, files no entry names. */
function checkUnused(
  context: PackContext,
  files: { images: Map<string, string>; fonts: Map<string, string> },
  fileNames: readonly string[],
): void {
  for (const id of context.assetIds) {
    if (!context.usedAssets.has(id)) context.report(`assets.${id}`, 'is not used by the pack');
  }
  for (const id of context.fontIds) {
    if (!context.usedFonts.has(id)) context.report(`fonts.${id}`, 'is not used by the pack');
  }
  for (const name of fileNames) {
    if (OTHER_FILES.includes(name)) continue;
    const known = name.startsWith('images/')
      ? files.images
      : name.startsWith('fonts/')
        ? files.fonts
        : null;
    if (known === null) context.report(name, 'has no place in a style pack');
    else if (!known.has(name)) context.report(name, 'is not listed in style.json');
  }
}

/**
 * Validates `json` (the parsed `style.json`) against the names of the files in the archive
 * (`fileNames`, as stored, such as `images/frame.png`).
 */
export function validateStylePack(
  json: unknown,
  fileNames: readonly string[],
  options: ValidateOptions = {},
): StylePackResult {
  if (!isPlainObject(json)) {
    return {
      ok: false,
      errors: [{ path: '(root)', message: 'must be a JSON object' }],
      omitted: 0,
    };
  }
  const context = checkedPack(json, fileNames, options);
  const { errors } = context;
  const maxErrors = options.maxErrors ?? STYLE_PACK_LIMITS.errors;
  if (errors.length > 0) {
    return {
      ok: false,
      errors: errors.slice(0, maxErrors),
      omitted: Math.max(0, errors.length - maxErrors),
    };
  }
  const manifest = json as unknown as StylePackManifest;
  const { needs, reads } = remember(manifest, context);
  return {
    ok: true,
    pack: {
      manifest,
      needs,
      values: [...context.usage.values].sort(),
      events: [...context.usage.events].sort(),
      reads,
    },
  };
}

type Findings = Pick<ValidatedStylePack, 'needs' | 'reads'>;

const FOUND = new WeakMap<StylePackManifest, Findings>();

function remember(manifest: StylePackManifest, context: PackContext): Findings {
  const findings = { needs: orderedNeeds(context.usage.needs), reads: context.reads() };
  FOUND.set(manifest, findings);
  return findings;
}

// Any problem found here is left aside: the files of the pack are not there to compare, and
// nothing an expression reads depends on them or on whose pack it is.
function findingsOf(manifest: StylePackManifest): Findings {
  return (
    FOUND.get(manifest) ??
    remember(manifest, checkedPack(manifest as unknown as Record<string, unknown>, [], {}))
  );
}

export function packReads(manifest: StylePackManifest): StyleReads {
  return findingsOf(manifest).reads;
}

export function packNeeds(manifest: StylePackManifest): readonly StyleNeed[] {
  return findingsOf(manifest).needs;
}

/**
 * What the checks find in `manifest` that its format version lets through (see
 * `PackContext.refuseSince`). The files beside the manifest are not there to compare.
 */
export function packWarnings(manifest: StylePackManifest): readonly StylePackError[] {
  return checkedPack(manifest as unknown as Record<string, unknown>, [], {}).warnings;
}

/** Runs every check of a pack on `json`; the context holds the problems and what the pack reads. */
function checkedPack(
  json: Record<string, unknown>,
  fileNames: readonly string[],
  options: ValidateOptions,
): PackContext {
  const elementType = typeof json.type === 'string' ? (json.type as StyledType) : 'text';
  const context = new PackContext(elementType, formatVersionOf(json.formatVersion));
  // A pack written for a later format: what this program checks it by is the old format's rules,
  // which say nothing true of it (a property it does not know may be one the format added). It is
  // refused for its version alone, in the one line that tells the user to update.
  if (context.formatVersion !== null && context.formatVersion > STYLE_PACK_FORMAT_VERSION) {
    context.report('formatVersion', 'This style pack needs a newer version of osu-replay-director');
    return context;
  }
  for (const key of Object.keys(json)) {
    if (!TOP_KEYS.includes(key)) context.report(key, 'is not a property of a style pack');
  }
  checkIdentity(context, json, options);
  checkOrientation(context, json);
  checkPlays(context, json);
  checkBox(context, json);
  checkScene(context, json);
  checkThumbnail(context, json);
  checkVars(context, json.vars);
  registerParams(context, json.params);
  checkSceneExit(context, json);
  checkFollow(context, json);
  const files = checkFiles(context, json, fileNames);
  checkKeyframeNames(context, json.keyframes);
  checkParams(context, json.params);
  context.checkVariables();
  checkEnabledIf(context, json.params);
  checkRoot(context, json.root);
  checkKeyframes(context, json.keyframes);
  checkUnused(context, files, fileNames);
  checkVersionFor(context);
  return context;
}

/** The line an install lists for `error`. */
export function formatStylePackError(error: StylePackError): string {
  return `${error.path}: ${error.message}`;
}
