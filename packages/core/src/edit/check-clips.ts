/**
 * The strict checks of the parts of an edit time line: clips, transforms, animated values,
 * transitions. Each throws `Invalid` at the first wrong field (see `field-checks.ts`); the time
 * line's own check (`check-edit-timeline.ts`) checks how the parts fit together.
 */

import { ASSET_TYPES, SHA256_HEX } from '../asset-refs.ts';
import {
  boolean,
  fail,
  integer,
  list,
  number,
  object,
  oneOf,
  pattern,
  text,
} from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';
import { checkLayoutRect } from '../layout/check-layout.ts';
import { ELEMENT_ID } from '../layout/layout.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { TRACK_ID } from './edit-timeline.ts';
import type { AudioClip, Transition, VideoClip } from './edit-timeline.ts';
import { transitionFits } from './join-kind.ts';
import type { JoinKind } from './join-kind.ts';
import {
  EDIT_LIMITS,
  FAIL_CLIP_LIMITS,
  MAX_KEYS_PER_PROPERTY,
  MAX_SOURCE_MS,
  MAX_VIDEO_MS,
  MAX_VOLUME_POINTS,
  MIN_CLIP_MS,
  NAME_LIMITS,
  PRIORITY_LIMITS,
  SCENE_CLIP_LIMITS,
  TRANSFORM_LIMITS,
  TRANSITION_LIMITS,
  VOLUME_LIMITS,
} from './limits.ts';
import { FAILURE_STYLES, FAST_FORWARD_SPEEDS, MIN_SEGMENT_MS } from './play-facts.ts';

/** What the checks of one time line count across its parts. */
export interface CheckCounts {
  /** Keyframes so far, the groups' included. */
  keys: number;
}

/** An id of the time line's form. */
export function checkId(value: unknown, path: string): string {
  return pattern(value, path, TRACK_ID, 'an id of 1 to 32 lower-case letters, digits and -');
}

/** A draw priority: null, or a whole number from -99 to 99 but 0. */
export function checkPriority(value: unknown, path: string): void {
  if (value === null) return;
  const priority = integer(value, path, PRIORITY_LIMITS.min, PRIORITY_LIMITS.max);
  if (priority === 0) fail(path, 'null or a whole number other than 0');
}

/** A value of a property, checked and returned for the checks that compare values. */
type ValueCheck = (value: unknown, path: string) => void;

export function checkVec2(value: unknown, path: string): void {
  const entries = list(value, path, 2);
  if (entries.length !== 2) fail(path, 'a pair of numbers');
  number(entries[0], `${path}[0]`, -TRANSFORM_LIMITS.position.x, TRANSFORM_LIMITS.position.x);
  number(entries[1], `${path}[1]`, -TRANSFORM_LIMITS.position.y, TRANSFORM_LIMITS.position.y);
}

export function checkScale(value: unknown, path: string): void {
  number(value, path, TRANSFORM_LIMITS.scale.min, TRANSFORM_LIMITS.scale.max);
}

export function checkRotation(value: unknown, path: string): void {
  number(value, path, TRANSFORM_LIMITS.rotation.min, TRANSFORM_LIMITS.rotation.max);
}

export function checkOpacity(value: unknown, path: string): void {
  number(value, path, 0, 1);
}

export function checkCrop(value: unknown, path: string): void {
  const sides = list(value, path, 4);
  if (sides.length !== 4) fail(path, 'four numbers: left, top, right, bottom');
  const [left, top, right, bottom] = sides.map((side, index) =>
    number(side, `${path}[${index}]`, 0, 1),
  ) as [number, number, number, number];
  if (!(left + right < 1)) fail(path, 'a crop whose left and right leave part of the box');
  if (!(top + bottom < 1)) fail(path, 'a crop whose top and bottom leave part of the box');
}

export function checkCurve(value: unknown, path: string): void {
  if (value === 'hold') return;
  const numbers = list(value, path, 4);
  if (numbers.length !== 4) fail(path, "'hold' or four numbers x1, y1, x2, y2");
  number(numbers[0], `${path}[0]`, 0, 1);
  number(numbers[1], `${path}[1]`, -0.5, 1.5);
  number(numbers[2], `${path}[2]`, 0, 1);
  number(numbers[3], `${path}[3]`, -0.5, 1.5);
}

/**
 * An `Animated` value: `value` and each key's value by `check`, keys sorted by `at` (none at the
 * same time) within `[minAt, maxAt]`, ids unique within the property, at most
 * `MAX_KEYS_PER_PROPERTY`; counted into `counts.keys` against the time line's limit.
 */
export function checkAnimated(
  value: unknown,
  path: string,
  check: ValueCheck,
  counts: CheckCounts,
  at: { min: number; max: number },
): void {
  const fields = object(value, path, ['value', 'keys']);
  check(fields.value, `${path}.value`);
  const keys = list(fields.keys, `${path}.keys`, MAX_KEYS_PER_PROPERTY);
  counts.keys += keys.length;
  if (counts.keys > EDIT_LIMITS.keys)
    fail(`${path}.keys`, `within ${EDIT_LIMITS.keys} keys in all`);
  const ids = new Set<string>();
  let previous = Number.NEGATIVE_INFINITY;
  keys.forEach((key, index) => {
    const keyPath = `${path}.keys[${index}]`;
    const entry = object(key, keyPath, ['id', 'at', 'value', 'curve']);
    const id = checkId(entry.id, `${keyPath}.id`);
    if (ids.has(id)) fail(`${keyPath}.id`, 'an id not used before in the property');
    ids.add(id);
    const time = number(entry.at, `${keyPath}.at`, at.min, at.max);
    if (!(time > previous)) fail(`${keyPath}.at`, 'later than the key before it');
    previous = time;
    check(entry.value, `${keyPath}.value`);
    checkCurve(entry.curve, `${keyPath}.curve`);
  });
}

/** Keys of a clip's property: ms from the clip's start, within the longest video either way. */
const CLIP_KEY_TIMES = Object.freeze({ min: -MAX_VIDEO_MS, max: MAX_VIDEO_MS });

export function checkTransform(value: unknown, path: string, counts: CheckCounts): void {
  const fields = object(value, path, ['rect', 'position', 'scale', 'rotation', 'opacity', 'crop']);
  if (fields.rect !== null) checkLayoutRect(fields.rect, `${path}.rect`);
  checkAnimated(fields.position, `${path}.position`, checkVec2, counts, CLIP_KEY_TIMES);
  checkAnimated(fields.scale, `${path}.scale`, checkScale, counts, CLIP_KEY_TIMES);
  checkAnimated(fields.rotation, `${path}.rotation`, checkRotation, counts, CLIP_KEY_TIMES);
  checkAnimated(fields.opacity, `${path}.opacity`, checkOpacity, counts, CLIP_KEY_TIMES);
  checkAnimated(fields.crop, `${path}.crop`, checkCrop, counts, CLIP_KEY_TIMES);
}

export function checkTransition(value: unknown, path: string): void {
  if (typeof value !== 'object' || value === null) fail(path, 'a transition');
  const kind = (value as { kind?: unknown }).kind;
  switch (kind) {
    case 'cut':
      object(value, path, ['kind']);
      return;
    case 'fade':
    case 'crossfade': {
      const fields = object(value, path, ['kind', 'durationMs', 'align', 'fadeGameplaySound']);
      const limits = TRANSITION_LIMITS[kind];
      number(fields.durationMs, `${path}.durationMs`, limits.min, limits.max);
      oneOf(fields.align, `${path}.align`, ['center', 'card']);
      boolean(fields.fadeGameplaySound, `${path}.fadeGameplaySound`);
      return;
    }
    case 'timeJump': {
      const fields = object(value, path, ['kind', 'durationMs']);
      const limits = TRANSITION_LIMITS[kind];
      number(fields.durationMs, `${path}.durationMs`, limits.min, limits.max);
      return;
    }
    case 'fastForward': {
      const fields = object(value, path, ['kind', 'speed']);
      oneOf(fields.speed, `${path}.speed`, FAST_FORWARD_SPEEDS);
      return;
    }
    default:
      fail(`${path}.kind`, 'one of cut, fade, crossfade, fastForward, timeJump');
  }
}

/**
 * A transition that sits on a join of kind `join`: a valid transition (`checkTransition`) that
 * the join can hold. A play join takes any kind but with the window centred and the gameplay
 * sound alone; a card join takes only a cut, fade or crossfade, and between two cards the window
 * is centred too and there is no gameplay sound to fade.
 */
export function checkJoinTransition(value: unknown, path: string, join: JoinKind): void {
  checkTransition(value, path);
  const transition = value as Transition;
  if (transitionFits(transition, join)) return;
  if (transition.kind === 'fade' || transition.kind === 'crossfade') {
    const where = join.kind === 'play' ? 'a join between plays' : 'a join between cards';
    if (transition.align !== 'center') fail(`${path}.align`, `center at ${where}`);
    fail(`${path}.fadeGameplaySound`, `false at ${where}`);
  }
  fail(
    `${path}.kind`,
    'cut, fade or crossfade at a card (a fast-forward or time skip needs two plays)',
  );
}

/** The keys every clip has, and those of each kind. */
const CLIP_KEYS = ['id', 'kind', 'start', 'disabled', 'name', 'fadeInMs', 'fadeOutMs'];
const VIDEO_CLIP_KEYS = {
  gameplay: ['inPoint', 'outPoint', 'transitionIn', 'followsPlay', 'transform'],
  scene: ['scene', 'duration', 'inPoint', 'transitionIn', 'transform'],
  fail: ['style', 'duration', 'transform'],
  element: ['elementId', 'duration', 'follows', 'media', 'transform'],
} as const;
const AUDIO_KEYS = ['gainDb', 'volume'];
const AUDIO_CLIP_KEYS = {
  gameplayAudio: ['stems', 'part'],
  song: ['inPoint', 'duration', 'speed'],
  media: ['source', 'inPoint', 'duration', 'loop'],
} as const;

function clipFields(
  value: unknown,
  path: string,
  kinds: Readonly<Record<string, readonly string[]>>,
) {
  if (typeof value !== 'object' || value === null) fail(path, 'a clip');
  const kind = (value as { kind?: unknown }).kind;
  if (typeof kind !== 'string' || !Object.hasOwn(kinds, kind)) {
    fail(`${path}.kind`, `one of ${Object.keys(kinds).join(', ')}`);
  }
  return { kind, extra: kinds[kind]! };
}

function checkClipBase(fields: Fields, path: string): void {
  checkId(fields.id, `${path}.id`);
  number(fields.start, `${path}.start`, 0, MAX_VIDEO_MS);
  boolean(fields.disabled, `${path}.disabled`);
  if (fields.name !== null) text(fields.name, `${path}.name`, NAME_LIMITS.clip, 0);
}

/** A clip's fades: each within its length, together at most that. */
export function checkFades(fields: Fields, path: string, length: number): void {
  const fadeIn = number(fields.fadeInMs, `${path}.fadeInMs`, 0, length);
  const fadeOut = number(fields.fadeOutMs, `${path}.fadeOutMs`, 0, length);
  if (!(fadeIn + fadeOut <= length)) fail(`${path}.fadeOutMs`, 'with the fade in at most the clip');
}

function checkSourceRange(fields: Fields, path: string): void {
  const inPoint = number(fields.inPoint, `${path}.inPoint`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
  const outPoint = number(fields.outPoint, `${path}.outPoint`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
  if (!(outPoint - inPoint >= MIN_SEGMENT_MS)) {
    fail(`${path}.outPoint`, `at least ${MIN_SEGMENT_MS} ms after the in-point`);
  }
}

/**
 * A video clip's own fields (what it refers to is checked with the whole time line); `clockRate`
 * gives a gameplay clip's length.
 */
export function checkVideoClip(
  value: unknown,
  path: string,
  counts: CheckCounts,
  clockRate: number,
): VideoClip {
  const { kind: found, extra } = clipFields(value, path, VIDEO_CLIP_KEYS);
  const kind = found as VideoClip['kind'];
  const fields = object(value, path, [...CLIP_KEYS, ...extra]);
  checkClipBase(fields, path);
  let length: number;
  switch (kind) {
    case 'gameplay': {
      checkSourceRange(fields, path);
      length = ((fields.outPoint as number) - (fields.inPoint as number)) / clockRate;
      if (fields.transitionIn !== null)
        checkTransition(fields.transitionIn, `${path}.transitionIn`);
      const follows = object(fields.followsPlay, `${path}.followsPlay`, ['start', 'end']);
      boolean(follows.start, `${path}.followsPlay.start`);
      boolean(follows.end, `${path}.followsPlay.end`);
      break;
    }
    case 'scene':
      oneOf(fields.scene, `${path}.scene`, SCENE_KINDS);
      length = number(
        fields.duration,
        `${path}.duration`,
        SCENE_CLIP_LIMITS.min,
        SCENE_CLIP_LIMITS.max,
      );
      number(fields.inPoint, `${path}.inPoint`, 0, MAX_SOURCE_MS);
      if (fields.transitionIn !== null)
        checkTransition(fields.transitionIn, `${path}.transitionIn`);
      break;
    case 'fail':
      oneOf(fields.style, `${path}.style`, FAILURE_STYLES);
      length = number(
        fields.duration,
        `${path}.duration`,
        FAIL_CLIP_LIMITS.min,
        FAIL_CLIP_LIMITS.max,
      );
      break;
    case 'element': {
      pattern(fields.elementId, `${path}.elementId`, ELEMENT_ID, 'an element id');
      length = number(fields.duration, `${path}.duration`, MIN_CLIP_MS, MAX_VIDEO_MS);
      if (fields.follows !== null) checkId(fields.follows, `${path}.follows`);
      const media = object(fields.media, `${path}.media`, ['inPoint']);
      // Negative only for an element without a file; `checkElementRefs` holds the others to 0.
      number(media.inPoint, `${path}.media.inPoint`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
      break;
    }
  }
  checkFades(fields, path, length);
  checkTransform(fields.transform, `${path}.transform`, counts);
  return value as VideoClip;
}

export function checkStems(value: unknown, path: string): void {
  const stems = object(value, path, ['musicDb', 'hitsoundsDb', 'effectsDb']);
  for (const key of ['musicDb', 'hitsoundsDb', 'effectsDb']) {
    number(stems[key], `${path}.${key}`, VOLUME_LIMITS.gain.min, VOLUME_LIMITS.gain.max);
  }
}

export function checkVolumeLine(value: unknown, path: string): void {
  const points = list(value, path, MAX_VOLUME_POINTS);
  const ids = new Set<string>();
  let previous = Number.NEGATIVE_INFINITY;
  points.forEach((point, index) => {
    const at = `${path}[${index}]`;
    const fields = object(point, at, ['id', 'at', 'db']);
    const id = checkId(fields.id, `${at}.id`);
    if (ids.has(id)) fail(`${at}.id`, 'an id not used before in the clip');
    ids.add(id);
    const time = number(fields.at, `${at}.at`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
    if (!(time > previous)) fail(`${at}.at`, 'later than the point before it');
    previous = time;
    number(fields.db, `${at}.db`, VOLUME_LIMITS.gain.min, VOLUME_LIMITS.gain.max);
  });
}

export function checkMediaSource(value: unknown, path: string): void {
  if (typeof value !== 'object' || value === null) fail(path, 'a source');
  const kind = (value as { kind?: unknown }).kind;
  if (kind === 'element') {
    const fields = object(value, path, ['kind', 'elementId']);
    pattern(fields.elementId, `${path}.elementId`, ELEMENT_ID, 'an element id');
    return;
  }
  if (kind !== 'asset') fail(`${path}.kind`, 'one of asset, element');
  const fields = object(value, path, ['kind', 'asset']);
  const asset = object(fields.asset, `${path}.asset`, ['sha256', 'type', 'name']);
  pattern(asset.sha256, `${path}.asset.sha256`, SHA256_HEX, 'a SHA-256 in lower-case hex');
  oneOf(asset.type, `${path}.asset.type`, ASSET_TYPES);
  text(asset.name, `${path}.asset.name`, 255);
}

/** An audio clip's own fields; `clockRate` gives a gameplay audio clip's length. */
export function checkAudioClip(value: unknown, path: string, clockRate: number): AudioClip {
  const { kind, extra } = clipFields(value, path, AUDIO_CLIP_KEYS);
  const part = kind === 'gameplayAudio' ? (value as { part?: unknown }).part : null;
  const partKeys = part === 'play' ? ['inPoint', 'outPoint'] : part === 'fail' ? ['duration'] : [];
  if (kind === 'gameplayAudio' && partKeys.length === 0) fail(`${path}.part`, 'one of play, fail');
  const fields = object(value, path, [...CLIP_KEYS, ...AUDIO_KEYS, ...extra, ...partKeys]);
  checkClipBase(fields, path);
  number(fields.gainDb, `${path}.gainDb`, VOLUME_LIMITS.gain.min, VOLUME_LIMITS.gain.max);
  checkVolumeLine(fields.volume, `${path}.volume`);
  let length: number;
  switch (kind) {
    case 'gameplayAudio':
      checkStems(fields.stems, `${path}.stems`);
      if (part === 'play') {
        checkSourceRange(fields, path);
        length = ((fields.outPoint as number) - (fields.inPoint as number)) / clockRate;
      } else {
        length = number(
          fields.duration,
          `${path}.duration`,
          FAIL_CLIP_LIMITS.min,
          FAIL_CLIP_LIMITS.max,
        );
      }
      break;
    case 'song':
      number(fields.inPoint, `${path}.inPoint`, 0, MAX_SOURCE_MS);
      length = number(fields.duration, `${path}.duration`, MIN_CLIP_MS, MAX_VIDEO_MS);
      oneOf(fields.speed, `${path}.speed`, ['normal', 'play']);
      break;
    default:
      checkMediaSource(fields.source, `${path}.source`);
      number(fields.inPoint, `${path}.inPoint`, 0, MAX_SOURCE_MS);
      length = number(fields.duration, `${path}.duration`, MIN_CLIP_MS, MAX_VIDEO_MS);
      boolean(fields.loop, `${path}.loop`);
  }
  checkFades(fields, path, length);
  return value as AudioClip;
}
