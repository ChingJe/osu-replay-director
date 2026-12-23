/**
 * The strict checks of the parts of an export job: what is played (`source`), the video, the
 * audio and the output (see `validate.ts`).
 */

import { REPLAY_GRADES } from '../grades.ts';
import { checkLibraryId } from '../library/check-library-id.ts';
import { LOCAL_ROW_LIMITS, LOCAL_ROW_SOURCES } from '../widgets/local-rows.ts';
import { AUTO_CURSOR_STYLES, AUTO_KEY_STYLES } from '../auto/auto-cursor.ts';
import {
  boolean,
  fail,
  integer,
  isPlainObject,
  list,
  number,
  object,
  oneOf,
  pattern,
  text,
} from '../field-checks.ts';
import { isSettingValue } from '../mods.ts';
import {
  AAC_BITRATES,
  FFMPEG_VIDEO_ENCODERS,
  FRAME_RATES,
  MAX_UTC_OFFSET,
  MOTION_BLUR_LIMITS,
  QUALITY_PRESETS,
  WEBCODECS_CODECS,
  WEBCODECS_HARDWARE,
  outputSizes,
} from './job.ts';
import type { FrameShape } from '../styles/reference-frame.ts';

/** Longest file name template, characters. */
export const MAX_TEMPLATE_LENGTH = 200;
const MAX_MODS = 32;
const MAX_MOD_SETTINGS = 16;
/** The longest name or text of a mod setting (osu!'s are short names of choices). */
const MAX_MOD_SETTING_TEXT = 64;
const MAX_TUNING_FIELDS = 64;
const SEED_MAX = 2 ** 31 - 1;

function beatmap(value: unknown, path: string): void {
  const fields = object(value, path, ['setId', 'md5']);
  checkLibraryId(fields.setId, `${path}.setId`);
  if (typeof fields.md5 !== 'string' || !/^[0-9a-f]{32}$/.test(fields.md5)) {
    fail(`${path}.md5`, 'an MD5 in lower-case hex');
  }
}

export function checkMods(value: unknown, path: string): void {
  if (!Array.isArray(value) || value.length > MAX_MODS)
    fail(path, `a list of at most ${MAX_MODS} mods`);
  value.forEach((mod: unknown, index) => {
    const at = `${path}[${index}]`;
    const fields = object(mod, at, ['acronym'], ['settings']);
    if (typeof fields.acronym !== 'string' || !/^[A-Za-z0-9]{1,4}$/.test(fields.acronym)) {
      fail(`${at}.acronym`, 'a mod acronym');
    }
    if (!Object.hasOwn(fields, 'settings')) return;
    const settings = fields.settings;
    if (!isPlainObject(settings) || Reflect.ownKeys(settings).length > MAX_MOD_SETTINGS) {
      fail(`${at}.settings`, `an object of at most ${MAX_MOD_SETTINGS} settings`);
    }
    for (const [name, setting] of Object.entries(settings)) {
      if (name.length > MAX_MOD_SETTING_TEXT) {
        fail(`${at}.settings`, `settings named in at most ${MAX_MOD_SETTING_TEXT} characters`);
      }
      if (
        !isSettingValue(setting) ||
        (typeof setting === 'string' && setting.length > MAX_MOD_SETTING_TEXT)
      ) {
        fail(
          `${at}.settings.${name}`,
          `a number, true, false or text of at most ${MAX_MOD_SETTING_TEXT} characters`,
        );
      }
    }
  });
}

/** Auto's cursor settings (`NormalizedAutoCursor`, every field given). */
export function checkAutoCursor(value: unknown, path: string): void {
  const fields = object(value, path, ['style', 'keys', 'seed', 'tuning']);
  oneOf(fields.style, `${path}.style`, AUTO_CURSOR_STYLES);
  oneOf(fields.keys, `${path}.keys`, AUTO_KEY_STYLES);
  integer(fields.seed, `${path}.seed`, 1, SEED_MAX);
  const tuning = fields.tuning;
  if (!isPlainObject(tuning) || Reflect.ownKeys(tuning).length > MAX_TUNING_FIELDS) {
    fail(`${path}.tuning`, 'an object of options');
  }
  // Every option is a number, or a short list of numbers (the wait kinds' shares).
  const isNumber = (entry: unknown) => typeof entry === 'number' && Number.isFinite(entry);
  for (const [name, setting] of Object.entries(tuning)) {
    const ok = Array.isArray(setting)
      ? setting.length <= 8 && setting.every(isNumber)
      : isNumber(setting);
    if (!ok) fail(`${path}.tuning.${name}`, 'a number or a list of numbers');
  }
}

/** The latest date a job may give, ms since 1970 (the latest a JavaScript date can be). */
const MAX_DATE_MS = 8.64e15;

/** What a job plays (`ExportSource`). */
export function checkSource(value: unknown, path: string): void {
  if (!isPlainObject(value)) fail(path, 'an object');
  const zone = (fields: Record<string, unknown>): void => {
    if (fields.utcOffset !== null) {
      integer(fields.utcOffset, `${path}.utcOffset`, -MAX_UTC_OFFSET, MAX_UTC_OFFSET);
    }
    boolean(fields.skipIntro, `${path}.skipIntro`);
  };
  if (value.kind === 'replay') {
    const fields = object(value, path, ['kind', 'replayId', 'beatmap', 'utcOffset', 'skipIntro']);
    checkLibraryId(fields.replayId, `${path}.replayId`);
    beatmap(fields.beatmap, `${path}.beatmap`);
    zone(fields);
  } else if (value.kind === 'auto') {
    const fields = object(value, path, [
      'kind',
      'beatmap',
      'mods',
      'cursor',
      'playedAt',
      'utcOffset',
      'skipIntro',
    ]);
    beatmap(fields.beatmap, `${path}.beatmap`);
    checkMods(fields.mods, `${path}.mods`);
    checkAutoCursor(fields.cursor, `${path}.cursor`);
    integer(fields.playedAt, `${path}.playedAt`, 0, MAX_DATE_MS);
    zone(fields);
  } else {
    fail(`${path}.kind`, 'replay or auto');
  }
}

/** `shape`: that of the video; the settings keep the size of a horizontal one. */
export function checkVideo(value: unknown, path: string, shape: FrameShape = 'horizontal'): void {
  const fields = object(value, path, [
    'width',
    'height',
    'fps',
    'quality',
    'motionBlur',
    'encoder',
  ]);
  const sizes = outputSizes(shape);
  if (!sizes.some(({ width, height }) => width === fields.width && height === fields.height)) {
    fail(
      `${path}.width`,
      `with height one of ${sizes.map(({ width, height }) => `${width}x${height}`).join(', ')}`,
    );
  }
  oneOf(fields.fps, `${path}.fps`, FRAME_RATES);
  oneOf(fields.quality, `${path}.quality`, QUALITY_PRESETS);
  const blur = object(fields.motionBlur, `${path}.motionBlur`, ['enabled', 'frames', 'shutter']);
  boolean(blur.enabled, `${path}.motionBlur.enabled`);
  const { frames, shutter } = MOTION_BLUR_LIMITS;
  integer(blur.frames, `${path}.motionBlur.frames`, frames.min, frames.max);
  number(blur.shutter, `${path}.motionBlur.shutter`, shutter.min, shutter.max);
  const encoder = fields.encoder;
  if (!isPlainObject(encoder)) fail(`${path}.encoder`, 'an object');
  if (encoder.kind === 'webcodecs') {
    const entry = object(encoder, `${path}.encoder`, ['kind', 'codec'], ['hardware']);
    oneOf(entry.codec, `${path}.encoder.codec`, WEBCODECS_CODECS);
    if (entry.hardware !== undefined) {
      oneOf(entry.hardware, `${path}.encoder.hardware`, WEBCODECS_HARDWARE);
    }
  } else if (encoder.kind === 'ffmpeg') {
    const entry = object(encoder, `${path}.encoder`, ['kind', 'encoder', 'audioBitrate']);
    oneOf(entry.encoder, `${path}.encoder.encoder`, FFMPEG_VIDEO_ENCODERS);
    oneOf(entry.audioBitrate, `${path}.encoder.audioBitrate`, AAC_BITRATES);
  } else {
    fail(`${path}.encoder.kind`, 'webcodecs or ffmpeg');
  }
}

/** How the gameplay looks (`GameplayLook`), every switch given. */
export function checkGameplayLook(value: unknown, path: string): void {
  const fields = object(value, path, [
    'cursorSize',
    'automaticCursorSize',
    'hideHit300',
    'skipIntro',
    'ignoreBeatmapHitsounds',
    'ignoreBeatmapColours',
    'ignoreBeatmapSkin',
  ]);
  number(fields.cursorSize, `${path}.cursorSize`, 0.5, 2);
  for (const key of [
    'automaticCursorSize',
    'hideHit300',
    'skipIntro',
    'ignoreBeatmapHitsounds',
    'ignoreBeatmapColours',
    'ignoreBeatmapSkin',
  ] as const) {
    boolean(fields[key], `${path}.${key}`);
  }
}

/** A local row's id. */
const LOCAL_ID = /^r:[0-9a-f]{8,64}$/;

/** A mod's acronym. */
const ACRONYM = /^[A-Z0-9]{1,3}$/;

/** Throws `Invalid` at the first field of `value` that is not a `LocalRow`; returns its id. */
function checkLocalRow(value: unknown, path: string): string {
  const fields = object(
    value,
    path,
    [
      'id',
      'name',
      'source',
      'client',
      'score',
      'accuracy',
      'combo',
      'misses',
      'mods',
      'grade',
      'pp',
    ],
    ['scoreId', 'rateMods', 'rate'],
  );
  const id = pattern(fields.id, `${path}.id`, LOCAL_ID, 'r: and the start of a file’s SHA-256');
  text(fields.name, `${path}.name`, LOCAL_ROW_LIMITS.name);
  oneOf(fields.source, `${path}.source`, LOCAL_ROW_SOURCES);
  oneOf(fields.client, `${path}.client`, ['stable', 'lazer']);
  const { score, combo, misses, pp, scoreId } = LOCAL_ROW_LIMITS;
  integer(fields.score, `${path}.score`, score.min, score.max);
  number(fields.accuracy, `${path}.accuracy`, 0, 1);
  integer(fields.combo, `${path}.combo`, combo.min, combo.max);
  integer(fields.misses, `${path}.misses`, misses.min, misses.max);
  oneOf(fields.grade, `${path}.grade`, REPLAY_GRADES);
  if (fields.pp !== null) number(fields.pp, `${path}.pp`, pp.min, pp.max);
  if (fields.scoreId !== undefined) {
    integer(fields.scoreId, `${path}.scoreId`, scoreId.min, scoreId.max);
  }
  for (const [index, mod] of list(fields.mods, `${path}.mods`, LOCAL_ROW_LIMITS.mods).entries()) {
    pattern(mod, `${path}.mods[${index}]`, ACRONYM, 'a mod acronym');
  }
  if (fields.rate !== undefined) {
    const { rate } = LOCAL_ROW_LIMITS;
    number(fields.rate, `${path}.rate`, rate.min, rate.max);
  }
  if (fields.rateMods !== undefined) {
    for (const [index, mod] of list(
      fields.rateMods,
      `${path}.rateMods`,
      LOCAL_ROW_LIMITS.mods,
    ).entries()) {
      pattern(mod, `${path}.rateMods[${index}]`, ACRONYM, 'a mod acronym');
    }
  }
  return id;
}

/** Throws `Invalid` at the first field of `value` that is not an `ExportLocal`; no row twice. */
export function checkExportLocal(value: unknown, path: string): void {
  const fields = object(value, path, ['rows']);
  const seen = new Set<string>();
  for (const [index, row] of list(fields.rows, `${path}.rows`, LOCAL_ROW_LIMITS.rows).entries()) {
    const id = checkLocalRow(row, `${path}.rows[${index}]`);
    if (seen.has(id)) fail(`${path}.rows[${index}].id`, 'different from the rows before');
    seen.add(id);
  }
}
