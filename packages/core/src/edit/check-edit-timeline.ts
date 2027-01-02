/**
 * The strict check of an edit time line from outside (a project, an export job, a style layout
 * preset's tracks): exactly the fields of the types, none filled in or clamped, and the parts
 * fitting together: ids unique, clips sorted and not overlapping, groups of adjacent tracks of
 * their own kind, links between clips, the element clips' looks and the job's files,
 * and the limits.
 *
 * Only references are checked, never whether a file exists: a missing file draws a placeholder
 * and is silent, it does not make a job invalid.
 */

import { boolean, fail, firstProblem, list, number, object, oneOf, text } from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';
import { checkProjectPlay } from '../library/project-play.ts';
import { checkAudioClip, checkId, checkVideoClip } from './check-clips.ts';
import type { CheckCounts } from './check-clips.ts';
import { checkTransitions } from './check-transitions.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import { needsPlayback, readsReplay, replayInPoint, replaySession } from './replay.ts';
import { OTHER_PLAYS } from './edit-timeline.ts';
import type { AudioClip, EditTimeline, OtherPlay, VideoClip, VideoTrack } from './edit-timeline.ts';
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
  checkClipLooks,
  checkMembership,
  checkSoundRefs,
  referable,
  uniqueIds,
} from './check-refs.ts';
import type { EditCheckContext, Unique } from './check-refs.ts';
import { comparesPlays, playOf, rangeRead, sidesOf } from './plays.ts';
import { MIN_SEGMENT_MS } from './play-facts.ts';
import { usedSkinEnvironments } from './clip-skins.ts';
import { shapeOf } from './frame-shape.ts';
import { MAX_SKIN_ENVIRONMENTS } from './playfield-look.ts';
import { trackTransitions } from './transition-windows.ts';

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

/** The range of the replay a play is cut from: at least the shortest playfield clip. */
function checkPlayExtent(value: unknown, path: string): void {
  const extent = object(value, path, ['start', 'end']);
  const start = number(extent.start, `${path}.start`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
  const end = number(extent.end, `${path}.end`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
  if (!(end - start >= MIN_SEGMENT_MS)) {
    fail(`${path}.end`, `at least ${MIN_SEGMENT_MS} ms after the start`);
  }
}

/** The plays besides the first, sorted by number; their numbers. */
function checkOthers(value: unknown, path: string): ReadonlySet<OtherPlay> {
  const entries = list(value, path, OTHER_PLAYS.length);
  if (entries.length === 0) fail(path, 'left out: a time line with one play has no others');
  const plays = new Set<OtherPlay>();
  let previous = 1;
  entries.forEach((entry, index) => {
    const at = `${path}[${index}]`;
    const fields = object(entry, at, ['play', 'replay', 'playExtent']);
    const play = oneOf<OtherPlay>(fields.play, `${at}.play`, OTHER_PLAYS);
    if (!(play > previous)) fail(`${at}.play`, 'after the play before it by number');
    previous = play;
    plays.add(play);
    if (checkProjectPlay(fields.replay, `${at}.replay`).kind !== 'replay') {
      fail(`${at}.replay.kind`, 'replay');
    }
    checkPlayExtent(fields.playExtent, `${at}.playExtent`);
  });
  return plays;
}

/**
 * Throws `Invalid` at the first field of `value` that is not a valid edit time line for
 * `context` (see the module's description).
 */
export function checkEditTimeline(value: unknown, path: string, context: EditCheckContext): void {
  const fields = object(
    value,
    path,
    ['clockRate', 'playExtent', 'video', 'audio', 'groups', 'links', 'master'],
    context.severalPlays === true ? ['shape', 'others'] : ['shape'],
  );
  if (Object.hasOwn(fields, 'shape')) oneOf(fields.shape, `${path}.shape`, ['vertical']);
  const clockRate = number(
    fields.clockRate,
    `${path}.clockRate`,
    CLOCK_RATE_LIMITS.min,
    CLOCK_RATE_LIMITS.max,
  );
  checkPlayExtent(fields.playExtent, `${path}.playExtent`);
  const plays = Object.hasOwn(fields, 'others')
    ? checkOthers(fields.others, `${path}.others`)
    : new Set<OtherPlay>();
  checkMasterBus(fields.master, `${path}.master`);
  const unique = uniqueIds();
  const counts: CheckCounts = { keys: 0 };
  const groupKinds = checkGroups(fields.groups, `${path}.groups`, unique);
  const clips = { count: 0 };
  const video = list(fields.video, `${path}.video`, EDIT_LIMITS.videoTracks).map((track, index) =>
    checkTrack(track, `${path}.video[${index}]`, 'video', {
      clockRate,
      unique,
      counts,
      clips,
      plays,
    }),
  ) as unknown as VideoTrack[];
  list(fields.audio, `${path}.audio`, EDIT_LIMITS.audioTracks).forEach((track, index) => {
    checkTrack(track, `${path}.audio[${index}]`, 'audio', {
      clockRate,
      unique,
      counts,
      clips,
      plays,
    });
  });
  const timeline = value as EditTimeline;
  checkMembership(timeline, path, groupKinds);
  checkReferences(timeline, path, context);
  checkReplayRanges(timeline, path);
  const clipIds = new Set<string>();
  for (const track of [...timeline.video, ...timeline.audio]) {
    for (const clip of track.clips) clipIds.add(clip.id);
  }
  checkLinks(fields.links, `${path}.links`, clipIds, unique);
  checkSimultaneousPlays(
    video.filter((track) => !track.disabled),
    path,
    timeline,
  );
  const environments = usedSkinEnvironments(
    timeline,
    shapeOf(timeline),
    context.looks === 'resolved' ? context.styles : BUILTIN_STYLES,
  ).length;
  if (environments > MAX_SKIN_ENVIRONMENTS) {
    fail(
      path,
      `a time line that uses at most ${MAX_SKIN_ENVIRONMENTS} different skins (counting the ignore beatmap switches), not ${environments}`,
    );
  }
}

/**
 * Null when `value` is a valid edit time line for `context`, else the problem.
 */
export function editTimelineProblem(value: unknown, context: EditCheckContext): string | null {
  return firstProblem(() => checkEditTimeline(value, 'timeline', context));
}

/**
 * Checks the groups (plain folders: an id, a kind, a name and whether they are collapsed); their
 * kinds by id.
 */
export function checkGroups(
  value: unknown,
  path: string,
  unique: Unique,
  mayBeUnnamed: readonly string[] = [],
): Map<string, 'video' | 'audio'> {
  const kinds = new Map<string, 'video' | 'audio'>();
  list(value, path, EDIT_LIMITS.groups).forEach((group, index) => {
    const at = `${path}[${index}]`;
    if (typeof group !== 'object' || group === null) fail(at, 'a group');
    const kind = oneOf<'video' | 'audio'>((group as { kind?: unknown }).kind, `${at}.kind`, [
      'video',
      'audio',
    ]);
    const fields = object(group, at, ['id', 'kind', 'name', 'collapsed']);
    const id = unique(fields.id, `${at}.id`);
    text(fields.name, `${at}.name`, NAME_LIMITS.group, mayBeUnnamed.includes(id) ? 0 : 1);
    boolean(fields.collapsed, `${at}.collapsed`);
    kinds.set(id, kind);
  });
  return kinds;
}

interface TrackCheck {
  clockRate: number;
  unique: Unique;
  counts: CheckCounts;
  clips: { count: number };
  /** The plays besides the first. */
  plays: ReadonlySet<OtherPlay>;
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
      ? object(value, path, [...shared, 'disabled', 'transitions'], ['beatmapVideo'])
      : object(value, path, [...shared, 'muted', 'volumeDb']);
  check.unique(fields.id, `${path}.id`);
  oneOf(fields.kind, `${path}.kind`, [kind]);
  text(fields.name, `${path}.name`, NAME_LIMITS.track, 0);
  if (fields.group !== null) checkId(fields.group, `${path}.group`);
  boolean(fields.locked, `${path}.locked`);
  if (kind === 'video') {
    boolean(fields.disabled, `${path}.disabled`);
    if (Object.hasOwn(fields, 'beatmapVideo')) {
      oneOf(fields.beatmapVideo, `${path}.beatmapVideo`, [true]);
    }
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
        ? checkVideoClip(entry, at, check.counts, check.clockRate, check.plays)
        : checkAudioClip(entry, at, check.clockRate, check.plays);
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

/** Element and card clips' looks and files, and the files sounds name. */
function checkReferences(timeline: EditTimeline, path: string, context: EditCheckContext): void {
  const refs = referable(context);
  timeline.video.forEach((track, trackIndex) => {
    track.clips.forEach((clip, index) => {
      if (clip.kind !== 'element' && clip.kind !== 'scene') return;
      const at = `${path}.video[${trackIndex}].clips[${index}]`;
      checkClipLooks(clip, at, refs);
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
 * Every clip that reads a replay starts inside the range it has something to read in; its end may
 * pass the end of that (the clip then holds the last state).
 */
function checkReplayRanges(timeline: EditTimeline, path: string): void {
  const inside = (clip: VideoClip | AudioClip, from: number, at: string): void => {
    const { start, end } = rangeRead(timeline, clip);
    if (from < start - TIME_EPSILON) {
      fail(at, `a range that starts inside the replay (${start} to ${end} ms of the beatmap)`);
    }
  };
  timeline.video.forEach((track, trackIndex) => {
    track.clips.forEach((clip, index) => {
      const at = `${path}.video[${trackIndex}].clips[${index}]`;
      if (clip.kind === 'playfield') inside(clip, clip.inPoint, `${at}.inPoint`);
      else if (readsReplay(clip)) inside(clip, replayInPoint(clip), `${at}.replay`);
    });
  });
  timeline.audio.forEach((track, trackIndex) => {
    track.clips.forEach((clip, index) => {
      if (clip.kind !== 'gameplayAudio' || clip.part !== 'play') return;
      inside(clip, clip.inPoint, `${path}.audio[${trackIndex}].clips[${index}].inPoint`);
    });
  });
}

/**
 * At most `MAX_SIMULTANEOUS_PLAYS` playbacks of the replay at once over the enabled tracks
 * `video`: the playfield clips and the element clips that read the replay count by session (see
 * `replaySession`), so a playfield and the HUD over it are one.
 */
function checkSimultaneousPlays(
  video: readonly VideoTrack[],
  path: string,
  timeline: Readonly<EditTimeline>,
): void {
  const { clockRate } = timeline;
  const events: { at: number; change: number; session: string }[] = [];
  /** `clip` is drawn from `from` to `to` (video ms): its own span, or a handle of a transition. */
  const draws = (clip: VideoClip, from: number, to: number): void => {
    // The play's end stands for the last judgement, which the time line does not know.
    const { end } = rangeRead(timeline, clip);
    if (clip.disabled || !needsPlayback(clip, end) || !(to > from)) return;
    for (const play of comparesPlays(clip) ? sidesOf(clip) : [playOf(clip)]) {
      const session = replaySession(clip, clockRate, play);
      events.push({ at: from, change: 1, session });
      // Touching clips (within the tolerance) are not drawn together.
      events.push({ at: to - TIME_EPSILON, change: -1, session });
    }
  };
  for (const track of video) {
    for (const clip of track.clips) draws(clip, clip.start, clipEnd(clip, clockRate));
    // A transition on a join draws each clip past its own span: its handle.
    for (const window of trackTransitions(track, clockRate, 0, timeline)) {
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
