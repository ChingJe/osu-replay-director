/**
 * The check every export job passes before it is queued: from the page (`export.enqueue`), from
 * a job file on the command line, and when the queue is read back after a restart. A job is
 * accepted only with exactly the fields of `ExportJob`, each in range; nothing is filled in or
 * clamped, so a job that is accepted renders exactly as written.
 */

import { parseLibraryId } from '../api-library.ts';
import { AUTO_CURSOR_STYLES, AUTO_KEY_STYLES } from '../auto/auto-cursor.ts';
import { isSettingValue } from '../mods.ts';
import {
  AAC_BITRATES,
  EXPORT_JOB_VERSION,
  FFMPEG_VIDEO_ENCODERS,
  FRAME_RATES,
  MOTION_BLUR_LIMITS,
  OUTPUT_RESOLUTIONS,
  QUALITY_PRESETS,
  TARGET_LUFS_LIMITS,
  WEBCODECS_CODECS,
} from './job.ts';
import {
  FAILURE_LIMITS,
  FAILURE_STYLES,
  FAST_FORWARD_SPEEDS,
  HUD_CONTINUITY,
  MIN_SEGMENT_MS,
  SCENE_DURATION_LIMITS,
  TRANSITION_KINDS,
  TRANSITION_LIMITS,
} from './program.ts';

/** Most segments a program may keep. */
export const MAX_SEGMENTS = 100;
/** Most entries of `ExportLook.elements`. */
export const MAX_ELEMENTS = 64;
/** Longest file name template, characters. */
export const MAX_TEMPLATE_LENGTH = 200;
/** Longest library id or path accepted. */
const MAX_ID_LENGTH = 512;
const MAX_PATH_LENGTH = 32_767;
const MAX_MODS = 32;
const MAX_MOD_SETTINGS = 16;
const MAX_TUNING_FIELDS = 64;
const SEED_MAX = 2 ** 31 - 1;

/** Thrown inside the check; carries the path of the first field that is wrong. */
class Invalid extends Error {}

type Fields = Record<string, unknown>;

function fail(path: string, expected: string): never {
  throw new Invalid(`${path} must be ${expected}`);
}

function isPlainObject(value: unknown): value is Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** `value` as an object with exactly `keys` (and `optional` ones if present). */
function object(value: unknown, path: string, keys: string[], optional: string[] = []): Fields {
  if (!isPlainObject(value)) fail(path, 'an object');
  const own = Reflect.ownKeys(value);
  for (const key of own) {
    if (typeof key !== 'string' || (!keys.includes(key) && !optional.includes(key))) {
      fail(path, `an object with the fields ${keys.join(', ')}`);
    }
  }
  for (const key of keys) if (!Object.hasOwn(value, key)) fail(`${path}.${key}`, 'present');
  return value;
}

function number(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    fail(path, `a number from ${min} to ${max}`);
  }
  return value;
}

function integer(value: unknown, path: string, min: number, max: number): number {
  if (!Number.isInteger(number(value, path, min, max))) fail(path, 'a whole number');
  return value as number;
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') fail(path, 'true or false');
  return value;
}

function oneOf<T>(value: unknown, path: string, options: readonly T[]): T {
  if (!options.includes(value as T)) fail(path, `one of ${options.join(', ')}`);
  return value as T;
}

function text(value: unknown, path: string, maxLength: number): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    fail(path, `a text of 1 to ${maxLength} characters`);
  }
  if (value.includes('\0')) fail(path, 'a text without NUL characters');
  return value;
}

function libraryId(value: unknown, path: string): void {
  if (parseLibraryId(text(value, path, MAX_ID_LENGTH)) === null) fail(path, 'a library id');
}

function beatmap(value: unknown, path: string): void {
  const fields = object(value, path, ['setId', 'md5']);
  libraryId(fields.setId, `${path}.setId`);
  if (typeof fields.md5 !== 'string' || !/^[0-9a-f]{32}$/.test(fields.md5)) {
    fail(`${path}.md5`, 'an MD5 in lower-case hex');
  }
}

function mods(value: unknown, path: string): void {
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
      if (!isSettingValue(setting)) fail(`${at}.settings.${name}`, 'a number, true, false or text');
    }
  });
}

function cursor(value: unknown, path: string): void {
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

function source(value: unknown, path: string): void {
  if (!isPlainObject(value)) fail(path, 'an object');
  if (value.kind === 'replay') {
    const fields = object(value, path, ['kind', 'replayId', 'beatmap']);
    libraryId(fields.replayId, `${path}.replayId`);
    beatmap(fields.beatmap, `${path}.beatmap`);
  } else if (value.kind === 'auto') {
    const fields = object(value, path, ['kind', 'beatmap', 'mods', 'cursor']);
    beatmap(fields.beatmap, `${path}.beatmap`);
    mods(fields.mods, `${path}.mods`);
    cursor(fields.cursor, `${path}.cursor`);
  } else {
    fail(`${path}.kind`, 'replay or auto');
  }
}

function rect(value: unknown, path: string): void {
  const fields = object(value, path, ['x', 'y', 'width', 'height']);
  number(fields.x, `${path}.x`, -100_000, 100_000);
  number(fields.y, `${path}.y`, -100_000, 100_000);
  number(fields.width, `${path}.width`, 1, 100_000);
  number(fields.height, `${path}.height`, 1, 100_000);
}

function look(value: unknown, path: string): void {
  const fields = object(
    value,
    path,
    ['skinId', 'backgroundDim', 'cursorSize', 'hideHit300', 'elements', 'scenes'],
    ['automaticCursorSize', 'skipIntro', 'ignoreBeatmapHitsounds', 'ignoreBeatmapColours'],
  );
  libraryId(fields.skinId, `${path}.skinId`);
  number(fields.backgroundDim, `${path}.backgroundDim`, 0, 1);
  number(fields.cursorSize, `${path}.cursorSize`, 0.5, 2);
  if (Object.hasOwn(fields, 'automaticCursorSize')) {
    boolean(fields.automaticCursorSize, `${path}.automaticCursorSize`);
  }
  boolean(fields.hideHit300, `${path}.hideHit300`);
  if (Object.hasOwn(fields, 'skipIntro')) boolean(fields.skipIntro, `${path}.skipIntro`);
  for (const key of ['ignoreBeatmapHitsounds', 'ignoreBeatmapColours'] as const) {
    if (Object.hasOwn(fields, key)) boolean(fields[key], `${path}.${key}`);
  }
  const elements = fields.elements;
  if (!isPlainObject(elements) || Reflect.ownKeys(elements).length > MAX_ELEMENTS) {
    fail(`${path}.elements`, `an object of at most ${MAX_ELEMENTS} elements`);
  }
  for (const [id, placement] of Object.entries(elements)) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) fail(`${path}.elements`, 'keyed by element ids');
    const at = `${path}.elements.${id}`;
    const entry = object(placement, at, ['visible'], ['rect']);
    boolean(entry.visible, `${at}.visible`);
    if (Object.hasOwn(entry, 'rect')) rect(entry.rect, `${at}.rect`);
  }
  const scenes = object(fields.scenes, `${path}.scenes`, ['accent', 'align']);
  if (typeof scenes.accent !== 'string' || !/^#[0-9a-f]{6}$/.test(scenes.accent)) {
    fail(`${path}.scenes.accent`, 'a colour #rrggbb in lower case');
  }
  oneOf(scenes.align, `${path}.scenes.align`, ['center', 'left']);
}

function transition(value: unknown, path: string): void {
  const fields = object(value, path, ['kind', 'fadeMs', 'crossfadeMs', 'speed', 'cardMs']);
  oneOf(fields.kind, `${path}.kind`, TRANSITION_KINDS);
  for (const key of ['fadeMs', 'crossfadeMs', 'cardMs'] as const) {
    const { min, max } = TRANSITION_LIMITS[key];
    number(fields[key], `${path}.${key}`, min, max);
  }
  oneOf(fields.speed, `${path}.speed`, FAST_FORWARD_SPEEDS);
}

function slot(value: unknown, path: string): void {
  const fields = object(value, path, ['enabled', 'durationMs']);
  boolean(fields.enabled, `${path}.enabled`);
  number(
    fields.durationMs,
    `${path}.durationMs`,
    SCENE_DURATION_LIMITS.min,
    SCENE_DURATION_LIMITS.max,
  );
}

function program(value: unknown, path: string): void {
  const fields = object(value, path, ['segments', 'hudContinuity', 'intro', 'outro', 'failure']);
  const segments = fields.segments;
  if (!Array.isArray(segments) || segments.length > MAX_SEGMENTS) {
    fail(`${path}.segments`, `a list of at most ${MAX_SEGMENTS} segments`);
  }
  let previousEnd = Number.NEGATIVE_INFINITY;
  segments.forEach((segment: unknown, index) => {
    const at = `${path}.segments[${index}]`;
    const entry = object(segment, at, ['start', 'end', 'transition']);
    const start = number(entry.start, `${at}.start`, -1e9, 1e9);
    const end = number(entry.end, `${at}.end`, -1e9, 1e9);
    if (end - start < MIN_SEGMENT_MS) fail(at, `at least ${MIN_SEGMENT_MS} ms long`);
    if (start < previousEnd) fail(at, 'after the segment before it');
    previousEnd = end;
    transition(entry.transition, `${at}.transition`);
  });
  oneOf(fields.hudContinuity, `${path}.hudContinuity`, HUD_CONTINUITY);
  const intro = object(fields.intro, `${path}.intro`, ['playerCard', 'beatmapCard', 'music']);
  slot(intro.playerCard, `${path}.intro.playerCard`);
  slot(intro.beatmapCard, `${path}.intro.beatmapCard`);
  oneOf(intro.music, `${path}.intro.music`, ['preview', 'none']);
  const outro = object(fields.outro, `${path}.outro`, ['results', 'music']);
  slot(outro.results, `${path}.outro.results`);
  oneOf(outro.music, `${path}.outro.music`, ['continue', 'none']);
  const failure = object(fields.failure, `${path}.failure`, [
    'style',
    'effectMs',
    'showCard',
    'cardMs',
    'continueToOutro',
  ]);
  oneOf(failure.style, `${path}.failure.style`, FAILURE_STYLES);
  const { effectMs, cardMs } = FAILURE_LIMITS;
  number(failure.effectMs, `${path}.failure.effectMs`, effectMs.min, effectMs.max);
  boolean(failure.showCard, `${path}.failure.showCard`);
  number(failure.cardMs, `${path}.failure.cardMs`, cardMs.min, cardMs.max);
  boolean(failure.continueToOutro, `${path}.failure.continueToOutro`);
}

function video(value: unknown, path: string): void {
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

function audio(value: unknown, path: string): void {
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

function output(value: unknown, path: string): void {
  const fields = object(value, path, ['folder', 'fileNameTemplate']);
  if (fields.folder !== null) text(fields.folder, `${path}.folder`, MAX_PATH_LENGTH);
  text(fields.fileNameTemplate, `${path}.fileNameTemplate`, MAX_TEMPLATE_LENGTH);
}

/**
 * Null when `value` is a valid `ExportJob`; otherwise what is wrong with the first bad field,
 * in English, starting with its path (for example `video.fps must be one of 30, 60, 120, 240`),
 * for the command line and the log. The main process also requires `output.folder` to be an
 * absolute path of its platform, which this platform-neutral check cannot tell.
 */
export function checkExportJob(value: unknown): string | null {
  try {
    const fields = object(value, 'job', [
      'version',
      'source',
      'look',
      'program',
      'video',
      'audio',
      'output',
    ]);
    if (fields.version !== EXPORT_JOB_VERSION) fail('job.version', String(EXPORT_JOB_VERSION));
    source(fields.source, 'source');
    look(fields.look, 'look');
    program(fields.program, 'program');
    video(fields.video, 'video');
    audio(fields.audio, 'audio');
    output(fields.output, 'output');
    return null;
  } catch (error) {
    if (error instanceof Invalid) return error.message;
    throw error;
  }
}
