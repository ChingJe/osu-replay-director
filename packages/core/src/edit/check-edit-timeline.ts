/**
 * The strict check of an edit time line from outside (a project, an export job, a style
 * layout preset's tracks): exactly the fields of the types, none filled in or clamped, and the parts
 * fitting together: ids unique, clips sorted and not overlapping, groups of adjacent tracks of their own kind, links between a video clip and
 * an audio clip, references to the layout's elements and the job's files, and the limits.
 *
 * Only references are checked, never whether a file exists: a missing file draws a placeholder
 * and is silent, it does not make a job invalid.
 */

import { boolean, fail, firstProblem, list, number, object, oneOf, text } from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';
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
import { checkTransitions } from './check-transitions.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import { readsReplay, replayClipOrigin, replaySession } from './replay.ts';
import type { AudioClip, EditTimeline, VideoClip, VideoTrack } from './edit-timeline.ts';
import {
  EDIT_LIMITS,
  CLOCK_RATE_LIMITS,
  MAX_SIMULTANEOUS_PLAYS,
  MAX_SOURCE_MS,
  MAX_VIDEO_MS,
  NAME_LIMITS,
  TARGET_LUFS_LIMITS,
  VOLUME_LIMITS,
} from './limits.ts';
import {
  checkLinks,
  checkElementRefs,
  checkMembership,
  checkSoundRefs,
  referable,
  uniqueIds,
} from './check-refs.ts';
import type { EditCheckContext, Unique } from './check-refs.ts';
import { MIN_SEGMENT_MS } from './play-facts.ts';
import { trackTransitions } from './transition-windows.ts';

/** Keys of a group's adjustment: video time, from the video's start to its longest. */
const GROUP_KEY_TIMES = Object.freeze({ min: 0, max: MAX_VIDEO_MS });

function checkTrackVolume(value: unknown, path: string): void {
  number(value, path, VOLUME_LIMITS.track.min, VOLUME_LIMITS.track.max);
}

/**
 * A master bus (`EditTimeline.master`, and the master of the mix rules): the volume within the
 * faders' range, the target within the loudness targets.
 */
export function checkMasterBus(value: unknown, path: string): void {
  const fields = object(value, path, ['volumeDb', 'normalize', 'targetLufs']);
  checkTrackVolume(fields.volumeDb, `${path}.volumeDb`);
  boolean(fields.normalize, `${path}.normalize`);
  number(fields.targetLufs, `${path}.targetLufs`, TARGET_LUFS_LIMITS.min, TARGET_LUFS_LIMITS.max);
}

/**
 * Throws `Invalid` at the first field of `value` that is not a valid edit time line for
 * `context` (see the module's description).
 */
export function checkEditTimeline(value: unknown, path: string, context: EditCheckContext): void {
  const fields = object(value, path, [
    'clockRate',
    'playExtent',
    'video',
    'audio',
    'groups',
    'links',
    'master',
  ]);
  const clockRate = number(
    fields.clockRate,
    `${path}.clockRate`,
    CLOCK_RATE_LIMITS.min,
    CLOCK_RATE_LIMITS.max,
  );
  const extent = object(fields.playExtent, `${path}.playExtent`, ['start', 'end']);
  const extentStart = number(
    extent.start,
    `${path}.playExtent.start`,
    -MAX_SOURCE_MS,
    MAX_SOURCE_MS,
  );
  const extentEnd = number(extent.end, `${path}.playExtent.end`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
  if (!(extentEnd - extentStart >= MIN_SEGMENT_MS)) {
    fail(`${path}.playExtent.end`, `at least ${MIN_SEGMENT_MS} ms after the start`);
  }
  checkMasterBus(fields.master, `${path}.master`);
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
  checkReplayRanges(timeline, path);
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
    { start: extentStart, end: extentEnd },
  );
}

/**
 * Null when `value` is a valid edit time line for `context`, else the problem.
 */
export function editTimelineProblem(value: unknown, context: EditCheckContext): string | null {
  return firstProblem(() => checkEditTimeline(value, 'timeline', context));
}

/**
 * Checks the groups; their kinds by id. Their keys' times are within `keyTimes`; a group has
 * `extra` fields besides its own (a layout preset's `keysFrom`), each given to `checkExtra`.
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

/** A track's own fields and clips: sorted, not overlapping. */
function checkTrack(
  value: unknown,
  path: string,
  kind: 'video' | 'audio',
  check: TrackCheck,
): Fields {
  const shared = ['id', 'kind', 'name', 'group', 'locked', 'clips'];
  const fields =
    kind === 'video'
      ? object(value, path, [...shared, 'hidden', 'disabled', 'priority', 'transitions'])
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
        ? checkVideoClip(entry, at, check.counts, check.clockRate)
        : checkAudioClip(entry, at, check.clockRate);
    check.unique(clip.id, `${at}.id`);
    const end = clipEnd(clip, check.clockRate);
    if (!(end <= MAX_VIDEO_MS)) fail(at, `a clip ending within ${MAX_VIDEO_MS} ms`);
    const previousEnd =
      previous === null ? Number.NEGATIVE_INFINITY : clipEnd(previous, check.clockRate);
    if (!(clip.start >= previousEnd - TIME_EPSILON)) {
      fail(`${at}.start`, 'at or after the end of the clip before it');
    }
    previous = clip;
  });
  if (kind === 'video') {
    checkTransitions(
      fields.transitions,
      `${path}.transitions`,
      clips as VideoClip[],
      check.clockRate,
      check.unique,
    );
  }
  return fields;
}

/** Element clips name elements of the layout; sounds name elements or files of the job. */
function checkReferences(timeline: EditTimeline, path: string, context: EditCheckContext): void {
  const refs = referable(context);
  timeline.video.forEach((track, trackIndex) => {
    track.clips.forEach((clip, index) => {
      if (clip.kind !== 'element') return;
      const at = `${path}.video[${trackIndex}].clips[${index}]`;
      checkElementRefs(clip, at, refs);
    });
  });
  timeline.audio.forEach((track, trackIndex) => {
    track.clips.forEach((clip, index) => {
      if (clip.kind !== 'media') return;
      checkSoundRefs(clip.source, `${path}.audio[${trackIndex}].clips[${index}].source`, refs);
    });
  });
}

/** Every clip that reads the replay reads inside the time line's `playExtent`. */
function checkReplayRanges(timeline: EditTimeline, path: string): void {
  const { start, end } = timeline.playExtent;
  const rate = timeline.clockRate;
  const inside = (from: number, to: number, at: string): void => {
    if (from < start - TIME_EPSILON || to > end + TIME_EPSILON) {
      fail(at, `a range inside the replay (${start} to ${end} ms of the beatmap)`);
    }
  };
  timeline.video.forEach((track, trackIndex) => {
    track.clips.forEach((clip, index) => {
      const at = `${path}.video[${trackIndex}].clips[${index}]`;
      if (clip.kind === 'playfield') inside(clip.inPoint, clip.outPoint, `${at}.inPoint`);
      else if (clip.kind === 'element' && clip.replay !== null) {
        inside(clip.replay.inPoint, clip.replay.inPoint + clip.duration * rate, `${at}.replay`);
      }
    });
  });
  timeline.audio.forEach((track, trackIndex) => {
    track.clips.forEach((clip, index) => {
      if (clip.kind !== 'gameplayAudio' || clip.part !== 'play') return;
      inside(clip.inPoint, clip.outPoint, `${path}.audio[${trackIndex}].clips[${index}].inPoint`);
    });
  });
}

/**
 * At most `MAX_SIMULTANEOUS_PLAYS` playbacks of the replay at once over the enabled tracks
 * `video`: the playfield clips and the element clips that read the replay count by session (the
 * origin they read the replay by, see `replaySession`), so a playfield and the HUD over it are one.
 */
function checkSimultaneousPlays(
  video: readonly VideoTrack[],
  path: string,
  clockRate: number,
  extent: Readonly<{ start: number; end: number }>,
): void {
  const events: { at: number; change: number; session: string }[] = [];
  /** `clip` is drawn from `from` to `to` (video ms): its own span, or a handle of a transition. */
  const draws = (clip: VideoClip, from: number, to: number): void => {
    if (clip.disabled || !readsReplay(clip) || !(to > from)) return;
    const session = replaySession(replayClipOrigin(clip, clockRate));
    events.push({ at: from, change: 1, session });
    // Touching clips (within the tolerance) are not drawn together.
    events.push({ at: to - TIME_EPSILON, change: -1, session });
  };
  for (const track of video) {
    for (const clip of track.clips) draws(clip, clip.start, clipEnd(clip, clockRate));
    // A transition on a join draws each clip past its own span: its handle.
    for (const window of trackTransitions(track, clockRate, 0, extent)) {
      if (!window.plays || window.left === null || window.right === null) continue;
      draws(window.left, clipEnd(window.left, clockRate), window.end);
      draws(window.right, window.start, window.right.start);
    }
  }
  // Ends before starts at the same instant.
  events.sort((a, b) => a.at - b.at || a.change - b.change);
  const open = new Map<string, number>();
  for (const event of events) {
    const count = (open.get(event.session) ?? 0) + event.change;
    if (count === 0) open.delete(event.session);
    else open.set(event.session, count);
    if (open.size > MAX_SIMULTANEOUS_PLAYS) {
      fail(path, `a time line playing at most ${MAX_SIMULTANEOUS_PLAYS} replays at once`);
    }
  }
}
