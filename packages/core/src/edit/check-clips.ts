/**
 * The strict checks of the parts of an edit time line: clips, transforms, animated values. Each throws `Invalid` at the first wrong field (see `field-checks.ts`); the time
 * line's own check (`check-edit-timeline.ts`) checks how the parts fit together.
 */

import { ASSET_KEY, ASSET_TYPES } from '../asset-refs.ts';
import {
  boolean,
  fail,
  hexColour,
  integer,
  list,
  number,
  object,
  oneOf,
  pattern,
  text,
} from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';
import { ANCHORS, LAYOUT_RECT_LIMITS } from '../styles/reference-frame.ts';
import { ELEMENT_TYPES } from '../styles/element-types.ts';
import type { StyledType } from '../styles/element-types.ts';
import { checkBeatmapOverrides } from '../styles/beatmap-overrides.ts';
import { checkPlayerOverrides } from '../styles/player-overrides.ts';
import { checkLibraryId } from '../library/check-library-id.ts';
import { checkBoardRows } from '../widgets/board-rows.ts';
import { checkCardBehind } from '../scenes/card-behind.ts';
import { checkHiddenMods } from '../scenes/hidden-mods.ts';
import { checkTopPlays } from '../scenes/top-plays.ts';
import { checkComponentTheme } from '../theme/theme.ts';
import { checkPlayfieldLook } from './check-playfield-look.ts';
import { STYLE_ID, styleIdType } from '../styles/registry.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { STORYBOARD_FRAMES, TRACK_ID } from './edit-timeline.ts';
import { STORYBOARD_PARTS } from '../storyboard/parts.ts';
import type { AudioClip, OtherPlay, VideoClip } from './edit-timeline.ts';
import { BACKGROUND_LIMITS } from '../styles/background-limits.ts';
import {
  CLIP_SPEED_LIMITS,
  EDIT_LIMITS,
  FAIL_CLIP_LIMITS,
  MAX_KEYS_PER_PROPERTY,
  MAX_SOURCE_MS,
  MAX_VIDEO_MS,
  MAX_VOLUME_POINTS,
  MIN_CLIP_MS,
  NAME_LIMITS,
  SCENE_CLIP_LIMITS,
  TRANSFORM_LIMITS,
  VOLUME_LIMITS,
} from './limits.ts';
import { MIN_SEGMENT_MS } from './play-facts.ts';
import { canNameAPlay, comparesPlays } from './plays.ts';

/** What the checks of one time line count across its parts. */
export interface CheckCounts {
  /** Keyframes so far. */
  keys: number;
}

/** An id of the time line's form. */
export function checkId(value: unknown, path: string): string {
  return pattern(value, path, TRACK_ID, 'an id of 1 to 32 lower-case letters, digits and -');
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
function checkAnimated(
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

/** Throws `Invalid` at the first field of `value` that is not a valid rectangle. */
function checkLayoutRect(value: unknown, path: string): void {
  const fields = object(value, path, ['x', 'y', 'width', 'height']);
  const { position, size } = LAYOUT_RECT_LIMITS;
  number(fields.x, `${path}.x`, position.min, position.max);
  number(fields.y, `${path}.y`, position.min, position.max);
  number(fields.width, `${path}.width`, size.min, size.max);
  number(fields.height, `${path}.height`, size.min, size.max);
}

export function checkTransform(value: unknown, path: string, counts: CheckCounts): void {
  const fields = object(value, path, ['rect', 'position', 'scale', 'rotation', 'opacity', 'crop']);
  if (fields.rect !== null) checkLayoutRect(fields.rect, `${path}.rect`);
  checkAnimated(fields.position, `${path}.position`, checkVec2, counts, CLIP_KEY_TIMES);
  checkAnimated(fields.scale, `${path}.scale`, checkScale, counts, CLIP_KEY_TIMES);
  checkAnimated(fields.rotation, `${path}.rotation`, checkRotation, counts, CLIP_KEY_TIMES);
  checkAnimated(fields.opacity, `${path}.opacity`, checkOpacity, counts, CLIP_KEY_TIMES);
  checkAnimated(fields.crop, `${path}.crop`, checkCrop, counts, CLIP_KEY_TIMES);
}

/** The keys every clip has, and those of each kind. */
const CLIP_KEYS = ['id', 'kind', 'start', 'disabled', 'name', 'fadeInMs', 'fadeOutMs'];
const VIDEO_CLIP_KEYS = {
  background: ['duration', 'dim', 'blur', 'colour', 'transform'],
  storyboard: ['duration', 'inPoint', 'dim', 'frame', 'transform'],
  playfield: ['inPoint', 'outPoint', 'look', 'transform'],
  scene: ['scene', 'styleId', 'options', 'theme', 'duration', 'inPoint', 'transform'],
  fail: ['duration', 'transform'],
  element: [
    'type',
    'styleId',
    'options',
    'theme',
    'anchor',
    'duration',
    'replay',
    'media',
    'transform',
  ],
} as const;
const AUDIO_KEYS = ['gainDb', 'volume'];
const AUDIO_CLIP_KEYS = {
  gameplayAudio: ['part', 'stems', 'ignoreBeatmapHitsounds'],
  song: ['inPoint', 'duration', 'speed'],
  media: ['source', 'inPoint', 'duration', 'stream', 'loop', 'speed', 'keepPitch'],
  storyboardAudio: ['inPoint', 'duration', 'skinId'],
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

/**
 * An element clip's type, style id, theme and anchor (shared with the layout preset's saved
 * clips). The options are checked with the time line (`checkClipLooks`): how strictly depends on
 * whether the styles are a registry's.
 */
export function checkElementIdentity(fields: Fields, path: string): void {
  const type = oneOf(fields.type, `${path}.type`, ELEMENT_TYPES);
  if (type === 'playfield') fail(`${path}.type`, 'an element type other than the playfield');
  checkStyleOf(fields, type, path);
  checkComponentTheme(fields.theme, `${path}.theme`);
  oneOf(fields.anchor, `${path}.anchor`, ANCHORS);
}

/** A clip's `styleId`: of the style id form and a style of `type` (an element type, or a card's scene). */
function checkStyleOf(fields: Fields, type: StyledType, path: string): void {
  const styleId = pattern(fields.styleId, `${path}.styleId`, STYLE_ID, 'a style id');
  if (styleIdType(styleId) !== type) fail(`${path}.styleId`, `a style of ${type}`);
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

function checkReplayStart(value: unknown, path: string): void {
  const replay = object(value, path, ['inPoint']);
  number(replay.inPoint, `${path}.inPoint`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
}

/** The field `play` where `clip` can have it: with no plays besides the first it is unknown. */
function playKeys(clip: Readonly<{ kind: string }>, plays: ReadonlySet<OtherPlay>): string[] {
  return plays.size > 0 && canNameAPlay(clip.kind) && !comparesPlays(clip) ? ['play'] : [];
}

function checkPlay(fields: Fields, path: string, plays: ReadonlySet<OtherPlay>): void {
  if (Object.hasOwn(fields, 'play')) oneOf(fields.play, `${path}.play`, [...plays]);
}

/**
 * A video clip's own fields (what it refers to is checked with the whole time line); `clockRate`
 * gives a playfield clip's length, `plays` are the ones besides the first.
 */
export function checkVideoClip(
  value: unknown,
  path: string,
  counts: CheckCounts,
  clockRate: number,
  plays: ReadonlySet<OtherPlay>,
): VideoClip {
  const { kind: found, extra } = clipFields(value, path, VIDEO_CLIP_KEYS);
  const kind = found as VideoClip['kind'];
  const optional =
    kind === 'scene'
      ? [
          'player',
          'beatmap',
          'topPlays',
          'skinId',
          'hiddenMods',
          'behind',
          'replay',
          'finalTag',
          ...(plays.size > 0 ? ['secondPlayer'] : []),
        ]
      : kind === 'element'
        ? ['player', 'beatmap', 'rows', 'skinId', 'ignoreBeatmapSkin']
        : kind === 'fail'
          ? ['look']
          : kind === 'storyboard'
            ? ['part', 'skinId', 'ignoreBeatmapSkin']
            : kind === 'background'
              ? ['follow']
              : [];
  const fields = object(
    value,
    path,
    [...CLIP_KEYS, ...extra],
    [...optional, ...playKeys(value as { kind: string }, plays)],
  );
  checkClipBase(fields, path);
  checkPlay(fields, path, plays);
  if (fields.player !== undefined) checkPlayerOverrides(fields.player, `${path}.player`);
  if (fields.secondPlayer !== undefined) {
    checkPlayerOverrides(fields.secondPlayer, `${path}.secondPlayer`);
  }
  if (fields.beatmap !== undefined) checkBeatmapOverrides(fields.beatmap, `${path}.beatmap`);
  if (fields.skinId !== undefined) checkLibraryId(fields.skinId, `${path}.skinId`);
  if (fields.hiddenMods !== undefined) checkHiddenMods(fields.hiddenMods, `${path}.hiddenMods`);
  if (fields.behind !== undefined) checkCardBehind(fields.behind, `${path}.behind`);
  if (fields.ignoreBeatmapSkin !== undefined) {
    boolean(fields.ignoreBeatmapSkin, `${path}.ignoreBeatmapSkin`);
  }
  if (fields.look !== undefined) checkPlayfieldLook(fields.look, `${path}.look`);
  if (fields.topPlays !== undefined) {
    // Only the results card lists best scores.
    if (fields.scene !== 'results')
      fail(`${path}.topPlays`, 'left out: only a results card lists best scores');
    checkTopPlays(fields.topPlays, `${path}.topPlays`);
  }
  for (const field of ['replay', 'finalTag'] as const) {
    if (kind === 'scene' && fields[field] !== undefined && fields.scene !== 'results')
      fail(`${path}.${field}`, 'left out: only a results card shows the result');
  }
  if (fields.finalTag !== undefined && fields.finalTag !== true)
    fail(`${path}.finalTag`, 'true, or left out');
  if (fields.rows !== undefined) {
    // Only a leaderboard lists rows.
    if (fields.type !== 'leaderboard')
      fail(`${path}.rows`, 'left out: only a leaderboard has rows');
    checkBoardRows(fields.rows, `${path}.rows`);
  }
  let length: number;
  switch (kind) {
    case 'background':
      length = number(fields.duration, `${path}.duration`, MIN_CLIP_MS, MAX_VIDEO_MS);
      number(fields.dim, `${path}.dim`, BACKGROUND_LIMITS.dim.min, BACKGROUND_LIMITS.dim.max);
      number(fields.blur, `${path}.blur`, BACKGROUND_LIMITS.blur.min, BACKGROUND_LIMITS.blur.max);
      if (fields.follow !== undefined) {
        const { min, max } = BACKGROUND_LIMITS.follow;
        number(fields.follow, `${path}.follow`, min, max);
      }
      if (fields.colour !== null) hexColour(fields.colour, `${path}.colour`);
      break;
    case 'storyboard':
      length = number(fields.duration, `${path}.duration`, MIN_CLIP_MS, MAX_VIDEO_MS);
      number(fields.inPoint, `${path}.inPoint`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
      number(fields.dim, `${path}.dim`, BACKGROUND_LIMITS.dim.min, BACKGROUND_LIMITS.dim.max);
      oneOf(fields.frame, `${path}.frame`, STORYBOARD_FRAMES);
      if (fields.part !== undefined) oneOf(fields.part, `${path}.part`, STORYBOARD_PARTS);
      // The skin and its switch come together: a clip keeps both or neither.
      if ((fields.skinId === undefined) !== (fields.ignoreBeatmapSkin === undefined)) {
        fail(
          fields.skinId === undefined ? `${path}.skinId` : `${path}.ignoreBeatmapSkin`,
          'missing: a storyboard clip keeps a skin and Ignore beatmap skin together',
        );
      }
      break;
    case 'playfield': {
      checkSourceRange(fields, path);
      checkPlayfieldLook(fields.look, `${path}.look`);
      length = ((fields.outPoint as number) - (fields.inPoint as number)) / clockRate;
      break;
    }
    case 'scene': {
      const scene = oneOf(fields.scene, `${path}.scene`, SCENE_KINDS);
      checkStyleOf(fields, scene, path);
      if (plays.size === 0 && comparesPlays(value as VideoClip)) {
        fail(`${path}.styleId`, 'that of a card of one play: this one needs a second play');
      }
      checkComponentTheme(fields.theme, `${path}.theme`);
      length = number(
        fields.duration,
        `${path}.duration`,
        SCENE_CLIP_LIMITS.min,
        SCENE_CLIP_LIMITS.max,
      );
      number(fields.inPoint, `${path}.inPoint`, 0, MAX_SOURCE_MS);
      if (fields.replay !== undefined) checkReplayStart(fields.replay, `${path}.replay`);
      break;
    }
    case 'fail':
      length = number(
        fields.duration,
        `${path}.duration`,
        FAIL_CLIP_LIMITS.min,
        FAIL_CLIP_LIMITS.max,
      );
      break;
    case 'element': {
      checkElementIdentity(fields, path);
      if (fields.type === 'comparison' && plays.size === 0) {
        fail(`${path}.type`, 'one that shows one play: a comparison needs a second play');
      }
      length = number(fields.duration, `${path}.duration`, MIN_CLIP_MS, MAX_VIDEO_MS);
      if (fields.replay !== null) checkReplayStart(fields.replay, `${path}.replay`);
      const media = object(fields.media, `${path}.media`, ['inPoint', 'speed']);
      // Negative only for a clip without a file; `checkClipLooks` holds the others to 0.
      number(media.inPoint, `${path}.media.inPoint`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
      number(media.speed, `${path}.media.speed`, CLIP_SPEED_LIMITS.min, CLIP_SPEED_LIMITS.max);
      break;
    }
  }
  checkFades(fields, path, length);
  checkTransform(fields.transform, `${path}.transform`, counts);
  return value as VideoClip;
}

function checkStems(value: unknown, path: string): void {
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
  if (kind !== 'asset') fail(`${path}.kind`, 'asset');
  const fields = object(value, path, ['kind', 'asset']);
  const asset = object(fields.asset, `${path}.asset`, ['sha256', 'type', 'name']);
  pattern(asset.sha256, `${path}.asset.sha256`, ASSET_KEY, 'a SHA-256 or link key');
  oneOf(asset.type, `${path}.asset.type`, ASSET_TYPES);
  text(asset.name, `${path}.asset.name`, 255);
}

/** The most sound tracks of a file a clip can name (the media index holds 16). */
const MAX_STREAMS = 16;

/** A media clip's `stream` and optional `streams`: track numbers, `streams` at least two, distinct, and starting with `stream`. */
export function checkStreams(fields: Fields, path: string): void {
  const stream = integer(fields.stream, `${path}.stream`, 0, MAX_STREAMS - 1);
  if (fields.streams === undefined) return;
  const streams = list(fields.streams, `${path}.streams`, MAX_STREAMS);
  for (const [n, entry] of streams.entries()) {
    integer(entry, `${path}.streams[${n}]`, 0, MAX_STREAMS - 1);
  }
  if (streams.length < 2 || new Set(streams).size !== streams.length || streams[0] !== stream) {
    fail(`${path}.streams`, 'at least two different track numbers, the first being the stream');
  }
}

/** An audio clip's own fields; `clockRate` and `plays` are as for `checkVideoClip`. */
export function checkAudioClip(
  value: unknown,
  path: string,
  clockRate: number,
  plays: ReadonlySet<OtherPlay>,
): AudioClip {
  const { kind, extra } = clipFields(value, path, AUDIO_CLIP_KEYS);
  const part = kind === 'gameplayAudio' ? (value as { part?: unknown }).part : null;
  const partKeys = part === 'play' ? ['inPoint', 'outPoint'] : part === 'fail' ? ['duration'] : [];
  if (kind === 'gameplayAudio' && partKeys.length === 0) fail(`${path}.part`, 'one of play, fail');
  const fields = object(
    value,
    path,
    [...CLIP_KEYS, ...AUDIO_KEYS, ...extra, ...partKeys],
    [
      ...(kind === 'media' ? ['streams'] : kind === 'gameplayAudio' ? ['skinId'] : []),
      ...playKeys(value as { kind: string }, plays),
    ],
  );
  checkClipBase(fields, path);
  checkPlay(fields, path, plays);
  number(fields.gainDb, `${path}.gainDb`, VOLUME_LIMITS.gain.min, VOLUME_LIMITS.gain.max);
  checkVolumeLine(fields.volume, `${path}.volume`);
  let length: number;
  switch (kind) {
    case 'gameplayAudio':
      checkStems(fields.stems, `${path}.stems`);
      boolean(fields.ignoreBeatmapHitsounds, `${path}.ignoreBeatmapHitsounds`);
      if (fields.skinId !== undefined) checkLibraryId(fields.skinId, `${path}.skinId`);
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
    case 'storyboardAudio':
      number(fields.inPoint, `${path}.inPoint`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
      length = number(fields.duration, `${path}.duration`, MIN_CLIP_MS, MAX_VIDEO_MS);
      checkLibraryId(fields.skinId, `${path}.skinId`);
      break;
    default:
      checkMediaSource(fields.source, `${path}.source`);
      number(fields.inPoint, `${path}.inPoint`, 0, MAX_SOURCE_MS);
      length = number(fields.duration, `${path}.duration`, MIN_CLIP_MS, MAX_VIDEO_MS);
      checkStreams(fields, path);
      boolean(fields.loop, `${path}.loop`);
      number(fields.speed, `${path}.speed`, CLIP_SPEED_LIMITS.min, CLIP_SPEED_LIMITS.max);
      boolean(fields.keepPitch, `${path}.keepPitch`);
  }
  checkFades(fields, path, length);
  return value as AudioClip;
}
