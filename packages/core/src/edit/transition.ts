/**
 * Transitions as played: a transition sits on a cut, over a window centred on it, and never makes
 * the video longer, so the clips around a cut can make its window shorter than the user set
 * (`effectiveTransition`). The frame plan, the audio schedule and the interface all read it here.
 */

import { clipDuration, TIME_EPSILON } from './clips.ts';
import type { EditTimeline, GameplayClip, Transition, VideoTrack } from './edit-timeline.ts';
import { FAST_FORWARD_LIMITS } from './limits.ts';
import { MIN_FAST_FORWARD_GAP_MS, playEnd } from './play-facts.ts';
import type { PlayFacts } from './play-facts.ts';

/** The transition at one cut as it plays. */
export interface EffectiveTransition {
  /** The clip before the cut and the clip after it (whose `transitionIn` it is). */
  left: string;
  right: string;
  /** Where they meet, video ms. */
  cut: number;
  /**
   * What plays. A fast-forward over a gap shorter than `MIN_FAST_FORWARD_GAP_MS` of video, or
   * backwards, plays as a cut; so does any transition shortened below two frames.
   */
  kind: Transition['kind'];
  /** The window's length, video ms: `[cut − duration / 2, cut + duration / 2]`; 0 for a cut. */
  duration: number;
  /**
   * The length asked for, video ms: the one set, or for a fast-forward the one its speed gives
   * (within `FAST_FORWARD_LIMITS`); 0 when it plays as a cut for its own reasons (a cut, a
   * fast-forward over too short a gap, a length set under two frames). A transition that only the
   * clips around it shortened below two frames keeps its `requested` and is `shortened`.
   */
  requested: number;
  /** Whether the clips around the cut made it shorter than `requested` (the label says so). */
  shortened: boolean;
  /**
   * A fast-forward's speed as played, in times the play's rate: the speed set, unless its length
   * was clamped or shortened (the skipped part then plays faster or slower). Null for other kinds.
   */
  speed: number | null;
  /**
   * For a crossfade, how long each side shows a held frame, video ms: a handle that reaches past
   * the play's extent (its start, or its end or fail) stops at that edge. 0 when none, and for
   * every other kind (they use only the clips' own pictures).
   */
  hold: { left: number; right: number };
}

/** The length of a fast-forward over `gap` beatmap ms at `speed`, video ms, before shortening. */
function fastForwardLength(gap: number, speed: number, clockRate: number): number {
  const length = gap / (clockRate * (speed - 1));
  return Math.min(FAST_FORWARD_LIMITS.max, Math.max(FAST_FORWARD_LIMITS.min, length));
}

/** A join as played, without the holds (which need the play facts). */
type Join = Omit<EffectiveTransition, 'hold'>;

/**
 * The joins of a track as played, by the id of each join's right clip. A window cannot reach past
 * either clip, nor into the window at a clip's other end: going left to right, each join gets at
 * most twice what is left of each clip (the left clip's length less half of its own incoming
 * window; the whole right clip), so an earlier cut keeps its length and a later one gives way.
 * Below two frames of `frameMs` a transition is a cut (`frameMs` 0: never).
 *
 * A join exists where two enabled gameplay clips touch and the right one has a `transitionIn`;
 * a disabled clip is empty time, so the joins next to it do not exist.
 */
export function trackJoins(
  track: Readonly<VideoTrack>,
  clockRate: number,
  frameMs: number,
): Map<string, Join> {
  const joins = new Map<string, Join>();
  let usedByLeft = 0;
  for (let index = 1; index < track.clips.length; index++) {
    const left = track.clips[index - 1]!;
    const right = track.clips[index]!;
    const join =
      right.kind === 'gameplay' &&
      left.kind === 'gameplay' &&
      right.transitionIn !== null &&
      !left.disabled &&
      !right.disabled &&
      Math.abs(left.start + clipDuration(left, clockRate) - right.start) <= TIME_EPSILON
        ? joinOf(left, right, right.transitionIn, clockRate, frameMs, usedByLeft)
        : null;
    if (join !== null) joins.set(right.id, join);
    usedByLeft = join === null ? 0 : join.duration / 2;
  }
  return joins;
}

function joinOf(
  left: Readonly<GameplayClip>,
  right: Readonly<GameplayClip>,
  transition: Readonly<Transition>,
  clockRate: number,
  frameMs: number,
  usedByLeft: number,
): Join {
  const join: Join = {
    left: left.id,
    right: right.id,
    cut: right.start,
    kind: 'cut',
    duration: 0,
    requested: 0,
    shortened: false,
    speed: null,
  };
  let requested: number;
  switch (transition.kind) {
    case 'cut':
      return join;
    case 'fastForward': {
      const gap = right.inPoint - left.outPoint;
      if (!(gap >= MIN_FAST_FORWARD_GAP_MS * clockRate)) return join;
      requested = fastForwardLength(gap, transition.speed, clockRate);
      break;
    }
    default:
      requested = transition.durationMs;
  }
  // A length set under two frames is a cut by its own reasons; `requested` stays 0 then.
  if (requested < 2 * frameMs || !(requested > 0)) return join;
  const leftRoom = clipDuration(left, clockRate) - usedByLeft;
  const rightRoom = clipDuration(right, clockRate);
  const duration = Math.min(requested, 2 * leftRoom, 2 * rightRoom);
  const shortened = duration < requested;
  if (duration < 2 * frameMs || !(duration > 0)) return { ...join, requested, shortened };
  const speed =
    transition.kind === 'fastForward'
      ? 1 + (right.inPoint - left.outPoint) / (duration * clockRate)
      : null;
  return { ...join, kind: transition.kind, duration, requested, shortened, speed };
}

/**
 * The transition into the gameplay clip `clipId` as it plays (see {@link EffectiveTransition});
 * null when the clip has no join (not a gameplay clip, no clip touching it on the left, or either
 * clip disabled). `frameMs` is the project's frame length (a transition under two frames is a
 * cut); the play facts give the extent a crossfade's handles stop at.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function effectiveTransition(
  timeline: Readonly<EditTimeline>,
  clipId: string,
  context: { facts: Readonly<PlayFacts>; frameMs: number },
): EffectiveTransition | null {
  const track = timeline.video.find((candidate) => candidate.clips.some((c) => c.id === clipId));
  if (track === undefined) return null;
  const join = trackJoins(track, timeline.clockRate, context.frameMs).get(clipId);
  if (join === undefined) return null;
  const hold = { left: 0, right: 0 };
  if (join.kind === 'crossfade') {
    const rate = timeline.clockRate;
    const half = join.duration / 2;
    const left = track.clips.find((clip) => clip.id === join.left) as GameplayClip;
    const right = track.clips.find((clip) => clip.id === join.right) as GameplayClip;
    const { play } = context.facts;
    const beyondEnd = (left.outPoint + half * rate - playEnd(play)) / rate;
    const beforeStart = (play.start - (right.inPoint - half * rate)) / rate;
    hold.left = Math.min(half, Math.max(0, beyondEnd));
    hold.right = Math.min(half, Math.max(0, beforeStart));
  }
  return { ...join, hold };
}
