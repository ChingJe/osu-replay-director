/**
 * The strict check of a layout preset read from a file: layout presets come from other people, so
 * nothing is filled in, clamped or skipped. A layout preset is accepted only with exactly the fields
 * of `LayoutPreset`, every text and list within its limit, every number finite and in range; the
 * first wrong field is reported by its path.
 *
 * The parts are checked as stored data: a style id need only be of the id form and name its
 * element's type (a layout preset made by a newer version may use styles this one does not have, and
 * applying it falls back to the type's default, with a warning), and the option values of a
 * style this version does not know need only be plain values. The values of the options a known
 * style has are checked against its schema.
 */

import { ASSET_KEY, ASSET_TYPES, MAX_ASSETS, SHA256_HEX, isLinkKey } from '../asset-refs.ts';
import type { AssetType } from '../asset-refs.ts';
import {
  checkAutoCursor,
  checkGameplayLook,
  checkVideo,
  MAX_TEMPLATE_LENGTH,
} from '../export/check-job-parts.ts';
import { timelineAssets } from '../edit/media-assets.ts';
import type { LayoutPresetTracks } from '../edit/preset-tracks.ts';
import { checkTimelineRules } from '../edit/rules.ts';
import {
  boolean,
  fail,
  firstProblem,
  integer,
  list,
  object,
  oneOf,
  pattern,
  text,
} from '../field-checks.ts';
import { checkVideoLayout } from '../layout/check-layout.ts';
import type { VideoLayout } from '../layout/layout.ts';
import { assetReferences } from '../layout/layout-assets.ts';
import { checkSceneLooks } from '../scenes/check-template.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import { acceptsValue } from '../styles/option-schema.ts';
import { STYLE_ID } from '../styles/registry.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { checkComponentTheme } from '../theme/theme.ts';
import { checkThumbnailDesign, thumbnailAssetTypes } from '../thumbnail/check-design.ts';
import type { ThumbnailDesign } from '../thumbnail/design.ts';
import { checkYoutubeTemplates } from '../thumbnail/youtube-text.ts';
import { checkLayoutPresetTracks } from './check-layout-preset-tracks.ts';
import {
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  LAYOUT_PRESET_LIMITS,
  LAYOUT_PRESET_PARTS,
} from './layout-preset.ts';
import type { LayoutPresetParts } from './layout-preset.ts';
import type { LayoutPresetAsset, LayoutPresetStylePack } from './layout-preset.ts';
import { packStyleIds } from './layout-preset-parts.ts';

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const PRESET_ID = /^[a-z][a-z0-9-]{0,31}:[a-z0-9][a-z0-9-]{0,47}$/;
const SKIN_NAME_LENGTH = 255;

function checkManifest(value: unknown, path: string): void {
  const fields = object(value, path, [
    'name',
    'author',
    'createdAt',
    'appVersion',
    'description',
    'baseLayoutPreset',
  ]);
  text(fields.name, `${path}.name`, LAYOUT_PRESET_LIMITS.name);
  text(fields.author, `${path}.author`, LAYOUT_PRESET_LIMITS.author, 0);
  pattern(fields.createdAt, `${path}.createdAt`, ISO_TIME, 'an ISO 8601 UTC time');
  pattern(fields.appVersion, `${path}.appVersion`, /^[0-9A-Za-z.+-]{1,32}$/, 'a version');
  if (fields.description !== null) {
    text(fields.description, `${path}.description`, LAYOUT_PRESET_LIMITS.description, 0);
  }
  if (fields.baseLayoutPreset !== null) {
    pattern(fields.baseLayoutPreset, `${path}.baseLayoutPreset`, PRESET_ID, 'a preset id');
  }
}

/** The parts that name files of the asset folder. */
interface FileParts {
  layout: VideoLayout | undefined;
  tracks: LayoutPresetTracks | undefined;
  thumb: ThumbnailDesign | undefined;
}

function checkParts(
  value: unknown,
  path: string,
  registry: StyleRegistry,
  assets: readonly LayoutPresetAsset[],
): FileParts {
  const parts = object(value, path, [], LAYOUT_PRESET_PARTS);
  if (Object.hasOwn(parts, 'layout')) {
    checkVideoLayout(parts.layout, `${path}.layout`, null);
    const { elements } = parts.layout as VideoLayout;
    // The values of options a known style has must be valid; options it does not have (added
    // by a newer version) are dropped when the layout preset is applied.
    for (const [index, element] of elements.entries()) {
      const style = registry.get(element.styleId);
      for (const [key, option] of Object.entries(element.options)) {
        const spec = style?.options.find((entry) => entry.key === key);
        if (spec !== undefined && !acceptsValue(spec, option)) {
          fail(`${path}.layout.elements[${index}].options.${key}`, `a valid ${spec.kind} option`);
        }
      }
    }
  }
  if (Object.hasOwn(parts, 'theme')) checkComponentTheme(parts.theme, `${path}.theme`);
  if (Object.hasOwn(parts, 'scenes')) checkSceneLooks(parts.scenes, `${path}.scenes`, null);
  if (Object.hasOwn(parts, 'timeline')) checkTimelineRules(parts.timeline, `${path}.timeline`);
  if (Object.hasOwn(parts, 'tracks')) {
    // The saved clips show the layout's elements and play the layout preset's sound files.
    if (!Object.hasOwn(parts, 'layout'))
      fail(`${path}.tracks`, 'a layout preset that has the layout too');
    checkLayoutPresetTracks(parts.tracks, `${path}.tracks`, {
      layout: parts.layout as VideoLayout,
      assets: assets.map(({ sha256, type, name }) => ({ sha256, type, name })),
    });
  }
  if (Object.hasOwn(parts, 'skin')) {
    const skin = object(parts.skin, `${path}.skin`, ['name', 'gameplay']);
    text(skin.name, `${path}.skin.name`, SKIN_NAME_LENGTH);
    checkGameplayLook(skin.gameplay, `${path}.skin.gameplay`);
  }
  if (Object.hasOwn(parts, 'cursor')) {
    const cursor = object(parts.cursor, `${path}.cursor`, ['auto']);
    checkAutoCursor(cursor.auto, `${path}.cursor.auto`);
  }
  if (Object.hasOwn(parts, 'export')) {
    const settings = object(parts.export, `${path}.export`, ['video', 'fileNameTemplate']);
    checkVideo(settings.video, `${path}.export.video`);
    text(settings.fileNameTemplate, `${path}.export.fileNameTemplate`, MAX_TEMPLATE_LENGTH);
  }
  if (Object.hasOwn(parts, 'youtube')) checkYoutubeTemplates(parts.youtube, `${path}.youtube`);
  if (Object.hasOwn(parts, 'thumb')) checkThumbnailDesign(parts.thumb, `${path}.thumb`);
  return {
    layout: parts.layout as VideoLayout | undefined,
    tracks: parts.tracks as LayoutPresetTracks | undefined,
    thumb: parts.thumb as ThumbnailDesign | undefined,
  };
}

/**
 * The files `parts` name: by kinds of file each accepts (`known`; a file named in several
 * places must suit all of them), and those that may be named by options this version does not
 * know (`possible`).
 */
function fileReferences(
  parts: FileParts,
  registry: StyleRegistry,
): { known: Map<string, readonly AssetType[]>; possible: Set<string> } {
  const { known, possible } = assetReferences(parts.layout, registry);
  const all = new Map(known);
  const named: [string, readonly AssetType[]][] = [...thumbnailAssetTypes(parts.thumb)];
  if (parts.tracks !== undefined) {
    for (const { sha256, type } of timelineAssets(parts.tracks)) named.push([sha256, [type]]);
  }
  for (const [hash, types] of named) {
    const before = all.get(hash);
    all.set(hash, before === undefined ? types : before.filter((type) => types.includes(type)));
  }
  return { known: all, possible };
}

/** The shape of the list of files, without what the parts use. */
function checkAssetList(value: unknown, path: string): LayoutPresetAsset[] {
  const assets = list(value, path, MAX_ASSETS);
  const listed = new Set<string>();
  let total = 0;
  return assets.map((asset, index) => {
    const at = `${path}[${index}]`;
    const fields = object(asset, at, ['sha256', 'type', 'name', 'bytes', 'packed']);
    const hash = pattern(fields.sha256, `${at}.sha256`, ASSET_KEY, 'a SHA-256 or link key');
    if (listed.has(hash)) fail(`${at}.sha256`, 'a file not listed before');
    listed.add(hash);
    const type = oneOf(fields.type, `${at}.type`, ASSET_TYPES);
    const name = text(fields.name, `${at}.name`, 255);
    const packed = boolean(fields.packed, `${at}.packed`);
    // A linked file is only a name here: there is nothing of it to pack.
    if (packed && isLinkKey(hash)) fail(`${at}.packed`, 'false for a linked file');
    // A file only named may be any size: it is not in the file.
    const bytes = integer(
      fields.bytes,
      `${at}.bytes`,
      1,
      packed ? LAYOUT_PRESET_LIMITS.assetBytes : Number.MAX_SAFE_INTEGER,
    );
    if (packed) total += bytes;
    if (total > LAYOUT_PRESET_LIMITS.totalBytes)
      fail(path, `files of at most ${LAYOUT_PRESET_LIMITS.totalBytes} bytes in all`);
    return { sha256: hash, type, name, bytes, packed };
  });
}

/** Every file the parts use is listed, and every file listed is used, as a kind its use takes. */
function checkAssetUse(
  assets: readonly LayoutPresetAsset[],
  path: string,
  parts: FileParts,
  registry: StyleRegistry,
): void {
  const { known, possible } = fileReferences(parts, registry);
  const listed = new Set<string>();
  assets.forEach((asset, index) => {
    const at = `${path}[${index}]`;
    listed.add(asset.sha256);
    const accepted = known.get(asset.sha256);
    if (accepted === undefined && !possible.has(asset.sha256)) fail(at, 'a file the parts use');
    if (accepted !== undefined && !accepted.includes(asset.type))
      fail(`${at}.type`, 'a kind of file its option takes');
  });
  for (const hash of known.keys()) {
    if (!listed.has(hash)) fail(path, `a list with every file the parts use (${hash} is missing)`);
  }
}

const SEMVER = /^\d+\.\d+\.\d+$/;

/**
 * The shape of the list of style packs, and that every pack listed is used by the parts. A style
 * outside the application's own namespace that is not listed is allowed (its pack is not
 * installed where the layout preset was made: its elements fall back to their type's default).
 */
function checkStylePacks(value: unknown, path: string, parts: LayoutPresetParts): void {
  const packs = list(value, path, LAYOUT_PRESET_LIMITS.stylePacks);
  const listed = new Set<string>();
  const hashes = new Set<string>();
  const used = packStyleIds(parts);
  packs.forEach((pack, index) => {
    const at = `${path}[${index}]`;
    const fields = object(pack, at, ['id', 'version', 'sha256']);
    const id = pattern(fields.id, `${at}.id`, STYLE_ID, 'a style id');
    if (id.startsWith('builtin:')) fail(`${at}.id`, "a style outside the application's own");
    pattern(fields.version, `${at}.version`, SEMVER, 'a version such as 1.0.0');
    const sha256 = pattern(fields.sha256, `${at}.sha256`, SHA256_HEX, 'a SHA-256');
    if (listed.has(id)) fail(`${at}.id`, 'a style not listed before');
    if (hashes.has(sha256)) fail(`${at}.sha256`, 'a file not listed before');
    listed.add(id);
    hashes.add(sha256);
    if (!used.has(id)) fail(at, 'a style pack the parts use');
  });
}

/**
 * Null when `value` is a valid `LayoutPreset` of the current format version; otherwise what is wrong
 * with the first bad field, starting with its path. `registry` (the built-in styles by default)
 * is what the option values of known styles are checked against.
 */
export function checkLayoutPreset(
  value: unknown,
  registry: StyleRegistry = BUILTIN_STYLES,
): string | null {
  return firstProblem(() => {
    const fields = object(value, 'layoutPreset', [
      'format',
      'version',
      'manifest',
      'parts',
      'assets',
      'stylePacks',
    ]);
    if (fields.format !== LAYOUT_PRESET_FORMAT) fail('layoutPreset.format', LAYOUT_PRESET_FORMAT);
    if (fields.version !== LAYOUT_PRESET_FORMAT_VERSION)
      fail('layoutPreset.version', String(LAYOUT_PRESET_FORMAT_VERSION));
    checkManifest(fields.manifest, 'manifest');
    // The files first: the saved tracks name sound files among them.
    const assets = checkAssetList(fields.assets, 'assets');
    const parts = checkParts(fields.parts, 'parts', registry, assets);
    checkAssetUse(assets, 'assets', parts, registry);
    checkStylePacks(fields.stylePacks, 'stylePacks', fields.parts as LayoutPresetParts);
  });
}
