/**
 * The strict checks of the parts of an export job every version of the format shares: what is
 * played (`source`), the video, the audio and the output (see `validate.ts`).
 */

import { parseLibraryId } from '../api-library.ts';
import { AUTO_CURSOR_STYLES, AUTO_KEY_STYLES } from '../auto/auto-cursor.ts';
import {
  boolean,
  fail,
  integer,
  isPlainObject,
  number,
  object,
  oneOf,
  text,
} from '../field-checks.ts';
import { isSettingValue } from '../mods.ts';
import {
  AAC_BITRATES,
  FFMPEG_VIDEO_ENCODERS,
  FRAME_RATES,
  MAX_UTC_OFFSET,
  MOTION_BLUR_LIMITS,
  OUTPUT_RESOLUTIONS,
  QUALITY_PRESETS,
  TARGET_LUFS_LIMITS,
  WEBCODECS_CODECS,
} from './job.ts';

/** Longest file name template, characters. */
export const MAX_TEMPLATE_LENGTH = 200;
/** Longest library id or path accepted. */
const MAX_ID_LENGTH = 512;
const MAX_PATH_LENGTH = 32_767;
const MAX_MODS = 32;
const MAX_MOD_SETTINGS = 16;
/** The longest name or text of a mod setting (osu!'s are short names of choices). */
const MAX_MOD_SETTING_TEXT = 64;
const MAX_TUNING_FIELDS = 64;
const SEED_MAX = 2 ** 31 - 1;

export function checkLibraryId(value: unknown, path: string): void {
  if (parseLibraryId(text(value, path, MAX_ID_LENGTH)) === null) fail(path, 'a library id');
}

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

/**
 * What a job plays (`ExportSource`); of a job of version 3 or before (`ExportSourceV3`) when not
 * `dated`.
 */
export function checkSource(value: unknown, path: string, dated = true): void {
  if (!isPlainObject(value)) fail(path, 'an object');
  const zone = (fields: Record<string, unknown>): void => {
    if (dated && fields.utcOffset !== null) {
      integer(fields.utcOffset, `${path}.utcOffset`, -MAX_UTC_OFFSET, MAX_UTC_OFFSET);
    }
  };
  if (value.kind === 'replay') {
    const keys = ['kind', 'replayId', 'beatmap', ...(dated ? ['utcOffset'] : [])];
    const fields = object(value, path, keys);
    checkLibraryId(fields.replayId, `${path}.replayId`);
    beatmap(fields.beatmap, `${path}.beatmap`);
    zone(fields);
  } else if (value.kind === 'auto') {
    const keys = ['kind', 'beatmap', 'mods', 'cursor', ...(dated ? ['playedAt', 'utcOffset'] : [])];
    const fields = object(value, path, keys);
    beatmap(fields.beatmap, `${path}.beatmap`);
    checkMods(fields.mods, `${path}.mods`);
    checkAutoCursor(fields.cursor, `${path}.cursor`);
    if (dated && fields.playedAt !== null) {
      integer(fields.playedAt, `${path}.playedAt`, 0, MAX_DATE_MS);
    }
    zone(fields);
  } else {
    fail(`${path}.kind`, 'replay or auto');
  }
}

export function checkVideo(value: unknown, path: string): void {
  const fields = object(value, path, [
    'width',
    'height',
    'fps',
    'quality',
    'motionBlur',
    'encoder',
  ]);
  if (
    !OUTPUT_RESOLUTIONS.some(
      ({ width, height }) => width === fields.width && height === fields.height,
    )
  ) {
    fail(
      `${path}.width`,
      `with height one of ${OUTPUT_RESOLUTIONS.map(({ width, height }) => `${width}x${height}`).join(', ')}`,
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
    const entry = object(encoder, `${path}.encoder`, ['kind', 'codec']);
    oneOf(entry.codec, `${path}.encoder.codec`, WEBCODECS_CODECS);
  } else if (encoder.kind === 'ffmpeg') {
    const entry = object(encoder, `${path}.encoder`, ['kind', 'encoder', 'audioBitrate']);
    oneOf(entry.encoder, `${path}.encoder.encoder`, FFMPEG_VIDEO_ENCODERS);
    oneOf(entry.audioBitrate, `${path}.encoder.audioBitrate`, AAC_BITRATES);
  } else {
    fail(`${path}.encoder.kind`, 'webcodecs or ffmpeg');
  }
}

export function checkAudio(value: unknown, path: string): void {
  const fields = object(value, path, [
    'music',
    'effects',
    'normalize',
    'targetLufs',
    'fadeInMs',
    'fadeOutMs',
  ]);
  number(fields.music, `${path}.music`, 0, 100);
  number(fields.effects, `${path}.effects`, 0, 100);
  boolean(fields.normalize, `${path}.normalize`);
  number(fields.targetLufs, `${path}.targetLufs`, TARGET_LUFS_LIMITS.min, TARGET_LUFS_LIMITS.max);
  number(fields.fadeInMs, `${path}.fadeInMs`, 0, 5000);
  number(fields.fadeOutMs, `${path}.fadeOutMs`, 0, 10000);
}

export function checkOutput(value: unknown, path: string): void {
  const fields = object(value, path, ['folder', 'fileNameTemplate']);
  if (fields.folder !== null) text(fields.folder, `${path}.folder`, MAX_PATH_LENGTH);
  text(fields.fileNameTemplate, `${path}.fileNameTemplate`, MAX_TEMPLATE_LENGTH);
}

/** How the gameplay looks (`GameplayLook`), every switch given. */
export function checkGameplayLook(value: unknown, path: string): void {
  const fields = object(value, path, [
    'backgroundDim',
    'cursorSize',
    'automaticCursorSize',
    'hideHit300',
    'skipIntro',
    'ignoreBeatmapHitsounds',
    'ignoreBeatmapColours',
    'ignoreBeatmapSkin',
  ]);
  number(fields.backgroundDim, `${path}.backgroundDim`, 0, 1);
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
