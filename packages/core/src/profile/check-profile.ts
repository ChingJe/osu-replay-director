/**
 * The strict check of a style profile read from a file: profiles come from other people, so
 * nothing is filled in, clamped or skipped. A profile is accepted only with exactly the fields
 * of `Profile`, every text and list within its limit, every number finite and in range; the
 * first wrong field is reported by its path.
 *
 * The parts are checked as stored data: a style id need only be of the id form and name its
 * element's type (a profile made by a newer version may use styles this one does not have, and
 * applying it falls back to the type's default, with a warning), and the option values of a
 * style this version does not know need only be plain values. The values of the options a known
 * style has are checked against its schema.
 */

import { ASSET_TYPES, MAX_ASSETS, SHA256_HEX } from '../asset-refs.ts';
import {
  checkAudio,
  checkAutoCursor,
  checkGameplayLook,
  checkVideo,
  MAX_TEMPLATE_LENGTH,
} from '../export/check-job-parts.ts';
import { checkFailureFields, checkSlotFields, checkTransition } from '../export/check-timeline.ts';
import { HUD_CONTINUITY } from '../export/program.ts';
import {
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
import { checkSceneLooks } from '../scenes/check-template.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import { acceptsValue } from '../styles/option-schema.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { checkComponentTheme } from '../theme/theme.ts';
import {
  PROFILE_FORMAT,
  PROFILE_FORMAT_VERSION,
  PROFILE_LIMITS,
  PROFILE_PARTS,
} from './profile.ts';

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
    'basePreset',
  ]);
  text(fields.name, `${path}.name`, PROFILE_LIMITS.name);
  text(fields.author, `${path}.author`, PROFILE_LIMITS.author, 0);
  pattern(fields.createdAt, `${path}.createdAt`, ISO_TIME, 'an ISO 8601 UTC time');
  pattern(fields.appVersion, `${path}.appVersion`, /^[0-9A-Za-z.+-]{1,32}$/, 'a version');
  if (fields.description !== null) {
    text(fields.description, `${path}.description`, PROFILE_LIMITS.description, 0);
  }
  if (fields.basePreset !== null) {
    pattern(fields.basePreset, `${path}.basePreset`, PRESET_ID, 'a preset id');
  }
}

function checkTimelineDefaults(value: unknown, path: string): void {
  const fields = object(value, path, ['intro', 'outro', 'failure', 'hudContinuity', 'transition']);
  const intro = object(fields.intro, `${path}.intro`, ['playerCard', 'beatmapCard', 'music']);
  for (const card of ['playerCard', 'beatmapCard'] as const) {
    const at = `${path}.intro.${card}`;
    checkSlotFields(object(intro[card], at, ['enabled', 'durationMs']), at);
  }
  oneOf(intro.music, `${path}.intro.music`, ['preview', 'none']);
  const outro = object(fields.outro, `${path}.outro`, ['results', 'music']);
  const results = `${path}.outro.results`;
  checkSlotFields(object(outro.results, results, ['enabled', 'durationMs']), results);
  oneOf(outro.music, `${path}.outro.music`, ['continue', 'none']);
  const failure = object(fields.failure, `${path}.failure`, [
    'style',
    'effectMs',
    'showCard',
    'cardMs',
    'continueToOutro',
  ]);
  checkFailureFields(failure, `${path}.failure`);
  oneOf(fields.hudContinuity, `${path}.hudContinuity`, HUD_CONTINUITY);
  checkTransition(fields.transition, `${path}.transition`);
}

/**
 * The files the layout's elements name: by asset options of styles `registry` has (`known`,
 * with the kinds of file every option naming it accepts: a file named by several options must
 * suit all of them, whatever the order of the elements), and by option values in the form of a
 * hash under keys no known style has (`possible`: options of a style this version does not
 * have, or added to a style by a newer version; they are dropped when the profile is applied,
 * but the file stays packed with it).
 */
function assetReferences(
  layout: VideoLayout | undefined,
  registry: StyleRegistry,
): { known: Map<string, readonly string[]>; possible: Set<string> } {
  const known = new Map<string, readonly string[]>();
  const possible = new Set<string>();
  for (const element of layout?.elements ?? []) {
    const style = registry.get(element.styleId);
    for (const [key, value] of Object.entries(element.options)) {
      if (typeof value !== 'string' || value === '') continue;
      const spec = style?.options.find((option) => option.key === key);
      if (spec?.kind === 'asset') {
        const before = known.get(value);
        known.set(
          value,
          before === undefined ? spec.types : before.filter((t) => spec.types.includes(t as never)),
        );
      } else if (spec === undefined && SHA256_HEX.test(value)) {
        possible.add(value);
      }
    }
  }
  return { known, possible };
}

/**
 * The hashes of the files `layout` names (by asset options of styles `registry` has, and by
 * option values in the form of a hash under keys no known style has): the files a profile with
 * this layout must pack, and may pack.
 */
export function layoutAssetHashes(
  layout: VideoLayout | undefined,
  registry: StyleRegistry = BUILTIN_STYLES,
): Set<string> {
  const { known, possible } = assetReferences(layout, registry);
  return new Set([...known.keys(), ...possible]);
}

function checkParts(
  value: unknown,
  path: string,
  registry: StyleRegistry,
): VideoLayout | undefined {
  const parts = object(value, path, [], PROFILE_PARTS);
  if (Object.hasOwn(parts, 'layout')) {
    checkVideoLayout(parts.layout, `${path}.layout`, null);
    const { elements } = parts.layout as VideoLayout;
    // The values of options a known style has must be valid; options it does not have (added
    // by a newer version) are dropped when the profile is applied.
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
  if (Object.hasOwn(parts, 'timeline')) checkTimelineDefaults(parts.timeline, `${path}.timeline`);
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
    const settings = object(parts.export, `${path}.export`, ['video', 'audio', 'fileNameTemplate']);
    checkVideo(settings.video, `${path}.export.video`);
    checkAudio(settings.audio, `${path}.export.audio`);
    text(settings.fileNameTemplate, `${path}.export.fileNameTemplate`, MAX_TEMPLATE_LENGTH);
  }
  if (Object.hasOwn(parts, 'youtube')) {
    const youtube = object(parts.youtube, `${path}.youtube`, ['title', 'description']);
    text(youtube.title, `${path}.youtube.title`, PROFILE_LIMITS.youtubeTitle, 0);
    text(youtube.description, `${path}.youtube.description`, PROFILE_LIMITS.youtubeDescription, 0);
  }
  return parts.layout as VideoLayout | undefined;
}

function checkAssets(
  value: unknown,
  path: string,
  layout: VideoLayout | undefined,
  registry: StyleRegistry,
): void {
  const assets = list(value, path, MAX_ASSETS);
  const { known, possible } = assetReferences(layout, registry);
  const listed = new Set<string>();
  let total = 0;
  for (const [index, asset] of assets.entries()) {
    const at = `${path}[${index}]`;
    const fields = object(asset, at, ['sha256', 'type', 'name', 'bytes']);
    const hash = pattern(fields.sha256, `${at}.sha256`, SHA256_HEX, 'a SHA-256 in lower-case hex');
    if (listed.has(hash)) fail(`${at}.sha256`, 'a file not listed before');
    listed.add(hash);
    const type = oneOf(fields.type, `${at}.type`, ASSET_TYPES);
    text(fields.name, `${at}.name`, 255);
    total += integer(fields.bytes, `${at}.bytes`, 1, PROFILE_LIMITS.assetBytes);
    if (total > PROFILE_LIMITS.totalBytes)
      fail(path, `files of at most ${PROFILE_LIMITS.totalBytes} bytes in all`);
    const accepted = known.get(hash);
    if (accepted === undefined && !possible.has(hash)) fail(at, 'a file the layout uses');
    if (accepted !== undefined && !accepted.includes(type))
      fail(`${at}.type`, 'a kind of file its option takes');
  }
  for (const hash of known.keys()) {
    if (!listed.has(hash))
      fail(path, `a list with every file the layout uses (${hash} is missing)`);
  }
}

/**
 * Null when `value` is a valid `Profile` of the current format version; otherwise what is wrong
 * with the first bad field, starting with its path. `registry` (the built-in styles by default)
 * is what the option values of known styles are checked against.
 */
export function checkProfile(
  value: unknown,
  registry: StyleRegistry = BUILTIN_STYLES,
): string | null {
  return firstProblem(() => {
    const fields = object(value, 'profile', ['format', 'version', 'manifest', 'parts', 'assets']);
    if (fields.format !== PROFILE_FORMAT) fail('profile.format', PROFILE_FORMAT);
    if (fields.version !== PROFILE_FORMAT_VERSION)
      fail('profile.version', String(PROFILE_FORMAT_VERSION));
    checkManifest(fields.manifest, 'manifest');
    const layout = checkParts(fields.parts, 'parts', registry);
    checkAssets(fields.assets, 'assets', layout, registry);
  });
}
