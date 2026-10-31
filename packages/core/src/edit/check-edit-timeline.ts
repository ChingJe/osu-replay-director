/**
 * The strict check of an edit time line from outside (a project, an export job, a style
 * profile's tracks): exactly the fields of the types, none filled in or clamped, and the parts
 * fitting together: ids unique, clips sorted and not overlapping, joins exactly where gameplay
 * clips touch, groups of adjacent tracks of their own kind, links between a video clip and an
 * audio clip, references to the layout's elements and the job's files, and the limits.
 *
 * Only references are checked, never whether a file exists: a missing file draws a placeholder
 * and is silent, it does not make a job invalid.
 */

import type { AssetRef } from '../asset-refs.ts';
import { boolean, fail, firstProblem, list, number, object, oneOf, text } from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';
import type { VideoLayout } from '../layout/layout.ts';
import type { ElementType } from '../styles/element-types.ts';
import {
  checkAnimated,
  checkAudioClip,
  checkId,
  checkOpacity,
  checkPriority,
  checkRotation,
  checkScale,
  checkVec2,
  checkVideoClip,
} from './check-clips.ts';
import type { CheckCounts } from './check-clips.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import type {
  AudioClip,
  EditTimeline,
  ElementClip,
  MediaAudioClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import {
  EDIT_LIMITS,
  CLOCK_RATE_LIMITS,
  MAX_SIMULTANEOUS_PLAYS,
  MAX_VIDEO_MS,
  NAME_LIMITS,
  VOLUME_LIMITS,
} from './limits.ts';
import { HUD_CONTINUITY } from './play-facts.ts';
import { trackJoins } from './transition.ts';

/** What a time line is checked against: the layout it goes with, and the job's files. */
export interface EditCheckContext {
  layout: Readonly<VideoLayout>;
  /** The files the job reads (`ExportLook.assets`); a user's sound clip must name one of them. */
  assets: readonly AssetRef[];
}

/** Element types whose clips can start inside their file (`media.inPoint`); others keep it 0. */
const MEDIA_ELEMENT_TYPES: readonly ElementType[] = ['image', 'video', 'logo'];

/** Keys of a group's adjustment: video time, from the video's start to its longest. */
const GROUP_KEY_TIMES = Object.freeze({ min: 0, max: MAX_VIDEO_MS });

function checkTrackVolume(value: unknown, path: string): void {
  number(value, path, VOLUME_LIMITS.track.min, VOLUME_LIMITS.track.max);
}

/**
 * Throws `Invalid` at the first field of `value` that is not a valid edit time line for
 * `context` (see the module's description).
 */
export function checkEditTimeline(value: unknown, path: string, context: EditCheckContext): void {
  const fields = object(value, path, [
    'clockRate',
    'video',
    'audio',
    'groups',
    'links',
    'hudContinuity',
  ]);
  const clockRate = number(
    fields.clockRate,
    `${path}.clockRate`,
    CLOCK_RATE_LIMITS.min,
    CLOCK_RATE_LIMITS.max,
  );
  oneOf(fields.hudContinuity, `${path}.hudContinuity`, HUD_CONTINUITY);
  const unique = uniqueIds();
  const counts: CheckCounts = { keys: 0 };
  const groupKinds = checkGroups(fields.groups, `${path}.groups`, unique, counts);
  const clips = { count: 0 };
  const video = list(fields.video, `${path}.video`, EDIT_LIMITS.videoTracks).map((track, index) =>
    checkTrack(track, `${path}.video[${index}]`, 'video', { clockRate, unique, counts, clips }),
  ) as unknown as VideoTrack[];
  list(fields.audio, `${path}.audio`, EDIT_LIMITS.audioTracks).forEach((track, index) => {
    checkTrack(track, `${path}.audio[${index}]`, 'audio', { clockRate, unique, counts, clips });
  });
  const timeline = value as EditTimeline;
  checkMembership(timeline, path, groupKinds);
  checkReferences(timeline, path, context);
  const sides = new Map<string, 'video' | 'audio'>();
  for (const track of timeline.video) for (const clip of track.clips) sides.set(clip.id, 'video');
  for (const track of timeline.audio) for (const clip of track.clips) sides.set(clip.id, 'audio');
  checkLinks(fields.links, `${path}.links`, sides, unique);
  const off = new Set(
    timeline.groups.filter((group) => group.kind === 'video' && group.disabled).map((g) => g.id),
  );
  checkSimultaneousPlays(
    video.filter((track) => !track.disabled && (track.group === null || !off.has(track.group))),
    path,
    clockRate,
  );
}

/**
 * Null when `value` is a valid edit time line for `context`, else the problem.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function editTimelineProblem(value: unknown, context: EditCheckContext): string | null {
  return firstProblem(() => checkEditTimeline(value, 'timeline', context));
}

/** Checks an id against the ids seen so far in the time line, and keeps it. */
export type Unique = (id: unknown, at: string) => string;

/** A {@link Unique} of its own: groups, tracks, clips and links share the ids it has seen. */
export function uniqueIds(): Unique {
  const ids = new Set<string>();
  return (id, at) => {
    const checked = checkId(id, at);
    if (ids.has(checked)) fail(at, 'an id no other group, track, clip or link has');
    ids.add(checked);
    return checked;
  };
}

/**
 * Checks the groups; their kinds by id. Their keys' times are within `keyTimes`; a group has
 * `extra` fields besides its own (a profile's `keysFrom`), each given to `checkExtra`.
 */
export function checkGroups(
  value: unknown,
  path: string,
  unique: Unique,
  counts: CheckCounts,
  keyTimes: { min: number; max: number } = GROUP_KEY_TIMES,
  extra: { keys: readonly string[]; check: (fields: Fields, at: string) => void } | null = null,
): Map<string, 'video' | 'audio'> {
  const kinds = new Map<string, 'video' | 'audio'>();
  list(value, path, EDIT_LIMITS.groups).forEach((group, index) => {
    const at = `${path}[${index}]`;
    if (typeof group !== 'object' || group === null) fail(at, 'a group');
    const kind = oneOf<'video' | 'audio'>((group as { kind?: unknown }).kind, `${at}.kind`, [
      'video',
      'audio',
    ]);
    const shared = ['id', 'kind', 'name', 'collapsed', 'locked', 'adjust', ...(extra?.keys ?? [])];
    const fields =
      kind === 'video'
        ? object(group, at, [...shared, 'hidden', 'disabled', 'priority'])
        : object(group, at, [...shared, 'muted']);
    const id = unique(fields.id, `${at}.id`);
    text(fields.name, `${at}.name`, NAME_LIMITS.group);
    boolean(fields.collapsed, `${at}.collapsed`);
    boolean(fields.locked, `${at}.locked`);
    if (kind === 'video') {
      boolean(fields.hidden, `${at}.hidden`);
      boolean(fields.disabled, `${at}.disabled`);
      checkPriority(fields.priority, `${at}.priority`);
      checkVideoAdjust(fields.adjust, `${at}.adjust`, counts, keyTimes);
    } else {
      boolean(fields.muted, `${at}.muted`);
      const adjust = object(fields.adjust, `${at}.adjust`, ['volumeDb']);
      checkAnimated(adjust.volumeDb, `${at}.adjust.volumeDb`, checkTrackVolume, counts, keyTimes);
    }
    // After the adjustment, so that `extra.check` can read its keys.
    extra?.check(fields, at);
    kinds.set(id, kind);
  });
  return kinds;
}

/**
 * Whether a checked group's adjustment has any keyframes.
 *
 * @internal Not used by the application yet (only the saved tracks' check calls it).
 */
export function groupHasKeys(adjust: unknown): boolean {
  const properties = Object.values(adjust as Record<string, unknown>);
  return properties.some((property) => {
    const keys = (property as { keys?: unknown } | null)?.keys;
    return Array.isArray(keys) && keys.length > 0;
  });
}

function checkVideoAdjust(
  value: unknown,
  path: string,
  counts: CheckCounts,
  keyTimes: { min: number; max: number },
): void {
  const adjust = object(value, path, ['pivot', 'opacity', 'position', 'scale', 'rotation']);
  if (adjust.pivot !== null) checkVec2(adjust.pivot, `${path}.pivot`);
  checkAnimated(adjust.opacity, `${path}.opacity`, checkOpacity, counts, keyTimes);
  checkAnimated(adjust.position, `${path}.position`, checkVec2, counts, keyTimes);
  checkAnimated(adjust.scale, `${path}.scale`, checkScale, counts, keyTimes);
  checkAnimated(adjust.rotation, `${path}.rotation`, checkRotation, counts, keyTimes);
}

interface TrackCheck {
  clockRate: number;
  unique: Unique;
  counts: CheckCounts;
  clips: { count: number };
}

/** A track's own fields and clips: sorted, not overlapping, joins exactly where gameplay clips touch. */
function checkTrack(
  value: unknown,
  path: string,
  kind: 'video' | 'audio',
  check: TrackCheck,
): Fields {
  const shared = ['id', 'kind', 'name', 'group', 'locked', 'clips'];
  const fields =
    kind === 'video'
      ? object(value, path, [...shared, 'hidden', 'disabled', 'priority'])
      : object(value, path, [...shared, 'muted', 'volumeDb']);
  check.unique(fields.id, `${path}.id`);
  oneOf(fields.kind, `${path}.kind`, [kind]);
  text(fields.name, `${path}.name`, NAME_LIMITS.track, 0);
  if (fields.group !== null) checkId(fields.group, `${path}.group`);
  boolean(fields.locked, `${path}.locked`);
  if (kind === 'video') {
    boolean(fields.hidden, `${path}.hidden`);
    boolean(fields.disabled, `${path}.disabled`);
    checkPriority(fields.priority, `${path}.priority`);
  } else {
    boolean(fields.muted, `${path}.muted`);
    checkTrackVolume(fields.volumeDb, `${path}.volumeDb`);
  }
  const room = EDIT_LIMITS.clips - check.clips.count;
  const clips = list(fields.clips, `${path}.clips`, room);
  check.clips.count += clips.length;
  let previous: VideoClip | AudioClip | null = null;
  clips.forEach((entry, index) => {
    const at = `${path}.clips[${index}]`;
    const clip =
      kind === 'video'
        ? checkVideoClip(entry, at, check.counts)
        : checkAudioClip(entry, at, check.clockRate);
    check.unique(clip.id, `${at}.id`);
    const end = clipEnd(clip, check.clockRate);
    if (!(end <= MAX_VIDEO_MS)) fail(at, `a clip ending within ${MAX_VIDEO_MS} ms`);
    const previousEnd =
      previous === null ? Number.NEGATIVE_INFINITY : clipEnd(previous, check.clockRate);
    if (!(clip.start >= previousEnd - TIME_EPSILON)) {
      fail(`${at}.start`, 'at or after the end of the clip before it');
    }
    if (clip.kind === 'gameplay') {
      const joined =
        previous?.kind === 'gameplay' && Math.abs(previousEnd - clip.start) <= TIME_EPSILON;
      if (joined && clip.transitionIn === null) {
        fail(`${at}.transitionIn`, 'a transition: the gameplay clip before it touches it');
      }
      if (!joined && clip.transitionIn !== null) {
        fail(`${at}.transitionIn`, 'null: no gameplay clip ends where it starts');
      }
    }
    previous = clip;
  });
  return fields;
}

/** The tracks and groups {@link checkMembership} reads: a track without `group` is in none. */
interface Membership {
  video: readonly { group?: string | null }[];
  audio: readonly { group?: string | null }[];
  groups: readonly { id: string; kind: 'video' | 'audio' }[];
}

/** Every track's group exists and is of its kind; every group has tracks, adjacent in their list. */
export function checkMembership(
  timeline: Membership,
  path: string,
  kinds: ReadonlyMap<string, 'video' | 'audio'>,
): void {
  for (const kind of ['video', 'audio'] as const) {
    const tracks = timeline[kind];
    const closed = new Set<string>();
    tracks.forEach((track, index) => {
      const at = `${path}.${kind}[${index}].group`;
      const group = track.group ?? null;
      const before = index > 0 ? (tracks[index - 1]!.group ?? null) : null;
      if (before !== null && before !== group) closed.add(before);
      if (group === null) return;
      if (kinds.get(group) !== kind) fail(at, `a ${kind} group of the time line, or null`);
      if (closed.has(group)) fail(at, `next to the other tracks of group ${group}`);
    });
  }
  timeline.groups.forEach((group, index) => {
    const tracks = group.kind === 'video' ? timeline.video : timeline.audio;
    if (!tracks.some((track) => track.group === group.id)) {
      fail(`${path}.groups[${index}]`, 'a group with at least one track');
    }
  });
}

/** What clips refer to outside the time line, for {@link checkElementRefs} and {@link checkSoundRefs}. */
export interface Referable {
  elements: ReadonlyMap<string, ElementType>;
  assets: ReadonlyMap<string, AssetRef>;
}

export function referable(context: EditCheckContext): Referable {
  return {
    elements: new Map(context.layout.elements.map((element) => [element.id, element.type])),
    assets: new Map(context.assets.map((asset) => [asset.sha256, asset])),
  };
}

/**
 * An element clip on track `trackId` names an element of the layout (not the playfield), keeps
 * `media.inPoint` 0 unless its element has media, and follows another of `videoTracks` or none.
 */
export function checkElementRefs(
  clip: Pick<ElementClip, 'elementId' | 'follows' | 'media'>,
  at: string,
  trackId: string,
  videoTracks: ReadonlySet<string>,
  refs: Referable,
): void {
  const type = refs.elements.get(clip.elementId);
  if (type === undefined || type === 'playfield') {
    fail(`${at}.elementId`, 'an element of the layout other than the playfield');
  }
  if (clip.media.inPoint !== 0 && !MEDIA_ELEMENT_TYPES.includes(type)) {
    fail(`${at}.media.inPoint`, '0 for an element without media');
  }
  if (clip.follows !== null && (!videoTracks.has(clip.follows) || clip.follows === trackId)) {
    fail(`${at}.follows`, 'another video track of the time line, or null');
  }
}

/** A sound clip's source names a video element of the layout, or a file of the job. */
export function checkSoundRefs(
  source: MediaAudioClip['source'],
  at: string,
  refs: Referable,
): void {
  if (source.kind === 'element') {
    if (refs.elements.get(source.elementId) !== 'video') {
      fail(`${at}.elementId`, 'a video element of the layout');
    }
    return;
  }
  const listed = refs.assets.get(source.asset.sha256);
  if (listed === undefined || listed.type !== source.asset.type) {
    fail(`${at}.asset`, "a file of the job's assets");
  }
}

/** Element clips name elements of the layout and follow other video tracks; sounds name elements or files of the job. */
function checkReferences(timeline: EditTimeline, path: string, context: EditCheckContext): void {
  const refs = referable(context);
  const videoTracks = new Set(timeline.video.map((track) => track.id));
  timeline.video.forEach((track, trackIndex) => {
    track.clips.forEach((clip, index) => {
      if (clip.kind !== 'element') return;
      const at = `${path}.video[${trackIndex}].clips[${index}]`;
      checkElementRefs(clip, at, track.id, videoTracks, refs);
    });
  });
  timeline.audio.forEach((track, trackIndex) => {
    track.clips.forEach((clip, index) => {
      if (clip.kind !== 'media') return;
      checkSoundRefs(clip.source, `${path}.audio[${trackIndex}].clips[${index}].source`, refs);
    });
  });
}

/**
 * Links: sorted by id, a video clip and an audio clip each (`sides`: the side of every clip by id),
 * every clip in at most one.
 */
export function checkLinks(
  value: unknown,
  path: string,
  sides: ReadonlyMap<string, 'video' | 'audio'>,
  unique: Unique,
): void {
  const linked = new Set<string>();
  let previous: string | null = null;
  list(value, path, EDIT_LIMITS.links).forEach((link, index) => {
    const at = `${path}[${index}]`;
    const fields = object(link, at, ['id', 'video', 'audio', 'sync']);
    const id = unique(fields.id, `${at}.id`);
    if (previous !== null && !(id > previous)) fail(`${at}.id`, 'after the link before it by id');
    previous = id;
    for (const side of ['video', 'audio'] as const) {
      const clip = checkId(fields[side], `${at}.${side}`);
      if (sides.get(clip) !== side) fail(`${at}.${side}`, `a ${side} clip of the time line`);
      if (linked.has(clip)) fail(`${at}.${side}`, 'a clip in no other link');
      linked.add(clip);
    }
    number(fields.sync, `${at}.sync`, -Number.MAX_VALUE, Number.MAX_VALUE);
  });
}

/**
 * At most `MAX_SIMULTANEOUS_PLAYS` gameplay clips drawn at once over the enabled tracks `video`
 * (a crossfade's window draws both of its clips). Counted without the two-frame rule (a window
 * under two frames counts too), which only ever counts more.
 */
function checkSimultaneousPlays(
  video: readonly VideoTrack[],
  path: string,
  clockRate: number,
): void {
  const events: { at: number; change: number }[] = [];
  for (const track of video) {
    const joins = trackJoins(track, clockRate, 0);
    const after = new Map<string, number>();
    const before = new Map<string, number>();
    for (const join of joins.values()) {
      if (join.kind !== 'crossfade') continue;
      after.set(join.left, join.duration / 2);
      before.set(join.right, join.duration / 2);
    }
    for (const clip of track.clips) {
      if (clip.kind !== 'gameplay' || clip.disabled) continue;
      events.push({ at: clip.start - (before.get(clip.id) ?? 0), change: 1 });
      // Touching clips (within the tolerance) are not drawn together.
      const end = clipEnd(clip, clockRate) + (after.get(clip.id) ?? 0) - TIME_EPSILON;
      events.push({ at: end, change: -1 });
    }
  }
  // Ends before starts at the same instant.
  events.sort((a, b) => a.at - b.at || a.change - b.change);
  let drawn = 0;
  for (const event of events) {
    drawn += event.change;
    if (drawn > MAX_SIMULTANEOUS_PLAYS) {
      fail(path, `a time line drawing at most ${MAX_SIMULTANEOUS_PLAYS} gameplay clips at once`);
    }
  }
}
