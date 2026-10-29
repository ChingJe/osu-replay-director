/**
 * The strict checks of a time line and of the program settings' parts it shares with version 1
 * export jobs (transitions, scene lengths, the failure screen): exactly the fields listed, in
 * range, or the first wrong field's path (see `field-checks.ts`).
 */

import {
  type Fields,
  boolean,
  fail,
  isPlainObject,
  list,
  number,
  object,
  oneOf,
  pattern,
} from '../field-checks.ts';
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
import { ELEMENT_ID } from '../layout/layout.ts';
import { CLIP_ID } from './timeline.ts';

/** Most kept parts of the play (segments, gameplay clips) a video may have. */
export const MAX_SEGMENTS = 100;
/** Most element spans a time line may have. */
export const MAX_SPANS = 1000;
/** Beatmap times accepted, ms. */
const TIME_LIMIT = 1e9;

export function checkTransition(value: unknown, path: string): void {
  const fields = object(value, path, ['kind', 'fadeMs', 'crossfadeMs', 'speed', 'cardMs']);
  oneOf(fields.kind, `${path}.kind`, TRANSITION_KINDS);
  for (const key of ['fadeMs', 'crossfadeMs', 'cardMs'] as const) {
    const { min, max } = TRANSITION_LIMITS[key];
    number(fields[key], `${path}.${key}`, min, max);
  }
  oneOf(fields.speed, `${path}.speed`, FAST_FORWARD_SPEEDS);
}

/** An intro or outro scene's switch and length (`SceneSlot`), among `fields` of `path`. */
export function checkSlotFields(fields: Fields, path: string): void {
  boolean(fields.enabled, `${path}.enabled`);
  const { min, max } = SCENE_DURATION_LIMITS;
  number(fields.durationMs, `${path}.durationMs`, min, max);
}

/** The failure screen's settings (`FailureSettings`), among `fields` of `path`. */
export function checkFailureFields(fields: Fields, path: string): void {
  oneOf(fields.style, `${path}.style`, FAILURE_STYLES);
  const { effectMs, cardMs } = FAILURE_LIMITS;
  number(fields.effectMs, `${path}.effectMs`, effectMs.min, effectMs.max);
  boolean(fields.showCard, `${path}.showCard`);
  number(fields.cardMs, `${path}.cardMs`, cardMs.min, cardMs.max);
  boolean(fields.continueToOutro, `${path}.continueToOutro`);
}

const FAILURE_KEYS = ['style', 'effectMs', 'showCard', 'cardMs', 'continueToOutro'] as const;

/**
 * The times a span of `clip` may cover, in the clip's own time: a scene from its start to its
 * length, a gameplay clip between its beatmap times (without end for the whole play), the
 * others from their start on (their length depends on the play).
 */
function clipBounds({ kind, fields }: { kind: string; fields: Fields }): [number, number] {
  if (kind === 'scene') return [0, fields.durationMs as number];
  if (kind === 'gameplay') {
    return [
      (fields.start as number | null) ?? Number.NEGATIVE_INFINITY,
      (fields.end as number | null) ?? Number.POSITIVE_INFINITY,
    ];
  }
  return [0, Number.POSITIVE_INFINITY];
}

/** A clip of a time line; returns its kind and id. */
function checkClip(value: unknown, path: string): { kind: string; id: string; fields: Fields } {
  if (!isPlainObject(value)) fail(path, 'an object');
  const kind = value.kind;
  let fields: Fields;
  switch (kind) {
    case 'scene':
      fields = object(value, path, ['kind', 'id', 'scene', 'enabled', 'durationMs']);
      oneOf(fields.scene, `${path}.scene`, ['playerCard', 'beatmapCard', 'results']);
      checkSlotFields(fields, path);
      break;
    case 'gameplay':
      fields = object(value, path, ['kind', 'id', 'start', 'end']);
      for (const key of ['start', 'end'] as const) {
        if (fields[key] !== null) number(fields[key], `${path}.${key}`, -TIME_LIMIT, TIME_LIMIT);
      }
      if ((fields.start === null) !== (fields.end === null)) {
        fail(path, 'a clip with both ends given, or neither (the whole play)');
      }
      break;
    case 'transition':
      fields = object(value, path, ['kind', 'id', 'transition']);
      checkTransition(fields.transition, `${path}.transition`);
      break;
    case 'fail':
      fields = object(value, path, ['kind', 'id', ...FAILURE_KEYS]);
      checkFailureFields(fields, path);
      break;
    default:
      fail(`${path}.kind`, 'one of scene, gameplay, transition, fail');
  }
  const id = pattern(fields.id, `${path}.id`, CLIP_ID, 'a clip id');
  return { kind: kind as string, id, fields };
}

/**
 * The gameplay clips and transitions between `from` and `to` (exclusive) of `clips`: gameplay
 * clips joined by one transition each, in time order, not overlapping, each at least
 * `MIN_SEGMENT_MS` long, at most `MAX_SEGMENTS`; or a single clip of the whole play.
 */
function checkGameplay(
  clips: { kind: string; fields: Fields }[],
  from: number,
  to: number,
  path: string,
): void {
  const middle = clips.slice(from, to);
  const gameplay = middle.filter((clip) => clip.kind === 'gameplay');
  if (gameplay.length === 0) fail(path, 'a list with a gameplay clip after the intro cards');
  if (gameplay.length > MAX_SEGMENTS)
    fail(path, `a list of at most ${MAX_SEGMENTS} gameplay clips`);
  middle.forEach((clip, index) => {
    const expected = index % 2 === 0 ? 'gameplay' : 'transition';
    if (clip.kind !== expected || (index === middle.length - 1 && expected !== 'gameplay')) {
      fail(`${path}[${from + index}]`, 'a gameplay clip, with one transition between two of them');
    }
  });
  if (gameplay.length === 1 && gameplay[0]!.fields.start === null) return;
  let previousEnd = Number.NEGATIVE_INFINITY;
  for (const [index, clip] of middle.entries()) {
    if (clip.kind !== 'gameplay') continue;
    const at = `${path}[${from + index}]`;
    const { start, end } = clip.fields;
    if (start === null || typeof start !== 'number' || typeof end !== 'number') {
      fail(at, 'a part of the play (the whole play is the only gameplay clip when it is kept)');
    }
    if (end - start < MIN_SEGMENT_MS) fail(at, `at least ${MIN_SEGMENT_MS} ms long`);
    if (start < previousEnd) fail(at, 'after the gameplay clip before it');
    previousEnd = end;
  }
}

/**
 * Throws `Invalid` at the first field of `value` that is not a valid `Timeline`: its clips in
 * the order the time line keeps (the player card, the beatmap card, the gameplay clips and their
 * transitions, the failure clip, the results), ids different, and spans that name clips of it
 * (with bounds in order, within the clip: see `clipBounds`). Which elements the spans name is the caller's to check (`elementIds`,
 * when given).
 */
export function checkTimeline(
  value: unknown,
  path: string,
  elementIds: ReadonlySet<string> | null,
): void {
  const fields = object(value, path, ['clips', 'hudContinuity', 'music', 'spans']);
  const raw = list(fields.clips, `${path}.clips`, 2 * MAX_SEGMENTS + 3);
  const clips = raw.map((clip, index) => checkClip(clip, `${path}.clips[${index}]`));
  const ids = new Set<string>();
  for (const [index, clip] of clips.entries()) {
    if (ids.has(clip.id)) fail(`${path}.clips[${index}].id`, 'different from the other clips');
    ids.add(clip.id);
  }
  const sceneAt = (index: number, scene: string): void => {
    const clip = clips[index];
    if (clip?.kind !== 'scene' || clip.fields.scene !== scene) {
      fail(`${path}.clips[${index}]`, `the ${scene} clip`);
    }
  };
  sceneAt(0, 'playerCard');
  sceneAt(1, 'beatmapCard');
  sceneAt(clips.length - 1, 'results');
  if (clips.at(-2)?.kind !== 'fail') fail(`${path}.clips[${clips.length - 2}]`, 'the fail clip');
  checkGameplay(clips, 2, clips.length - 2, `${path}.clips`);
  oneOf(fields.hudContinuity, `${path}.hudContinuity`, HUD_CONTINUITY);
  const music = object(fields.music, `${path}.music`, ['intro', 'outro']);
  oneOf(music.intro, `${path}.music.intro`, ['preview', 'none']);
  oneOf(music.outro, `${path}.music.outro`, ['continue', 'none']);
  const spans = list(fields.spans, `${path}.spans`, MAX_SPANS);
  for (const [index, span] of spans.entries()) {
    const at = `${path}.spans[${index}]`;
    const entry = object(span, at, ['elementId', 'clipId', 'start', 'end']);
    const elementId = pattern(entry.elementId, `${at}.elementId`, ELEMENT_ID, 'an element id');
    if (elementIds !== null && !elementIds.has(elementId)) {
      fail(`${at}.elementId`, 'an element of the layout');
    }
    const clipId = pattern(entry.clipId, `${at}.clipId`, CLIP_ID, 'a clip id');
    const clip = clips.find((candidate) => candidate.id === clipId);
    if (clip === undefined) fail(`${at}.clipId`, 'a clip of the time line');
    const [lower, upper] = clipBounds(clip);
    for (const key of ['start', 'end'] as const) {
      if (entry[key] === null) continue;
      const time = number(entry[key], `${at}.${key}`, -TIME_LIMIT, TIME_LIMIT);
      // A span starts before its clip ends and ends after it starts, all within the clip.
      const inside =
        key === 'start' ? time >= lower && time < upper : time > lower && time <= upper;
      if (!inside) fail(`${at}.${key}`, 'a time within its clip');
    }
    if (
      typeof entry.start === 'number' &&
      typeof entry.end === 'number' &&
      entry.end <= entry.start
    ) {
      fail(at, 'a span that ends after it starts');
    }
  }
}
