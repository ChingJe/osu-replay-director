/**
 * Transitions as played: a transition sits on a join of two clips of a track, over a window that
 * never makes the video longer, so the clips around a join can make its window shorter than the
 * user set (`effectiveTransition`). The window is centred on the cut, or, at a join with a card
 * that asks for it, entirely on the card's side. The frame plan, the audio schedule and the
 * interface all read it here.
 */

import { clipDuration, TIME_EPSILON } from './clips.ts';
import type {
  EditTimeline,
  GameplayClip,
  Transition,
  TransitionAlign,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { joinKind } from './join-kind.ts';
import type { JoinKind } from './join-kind.ts';
import { FAST_FORWARD_LIMITS } from './limits.ts';
import { MIN_FAST_FORWARD_GAP_MS, playEnd } from './play-facts.ts';
import type { PlayFacts } from './play-facts.ts';

/** The transition at one join as it plays. */
export interface EffectiveTransition {
  /** The clip before the cut and the clip after it (whose `transitionIn` it is). */
  left: string;
  right: string;
  /** What kind of join it is (`joinKind`). */
  join: JoinKind;
  /** Where they meet, video ms. */
  cut: number;
  /**
   * What plays. A fast-forward over a gap shorter than `MIN_FAST_FORWARD_GAP_MS` of video, or
   * backwards, plays as a cut; so does any transition shortened below two frames.
   */
  kind: Transition['kind'];
  /**
   * Where the window lies: `center` is `[cut − duration / 2, cut + duration / 2]`; `card` is the
   * whole window on the card's side of the cut. Always `center` at a join between plays or
   * between two cards, and for a cut.
   */
  align: TransitionAlign;
  /** The window's length, video ms; 0 for a cut. */
  duration: number;
  /** The window's first and last instants, video ms (`start + duration = end`); both the cut for a cut. */
  start: number;
  end: number;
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
  /** Whether the gameplay sound fades with the gameplay picture (only at a card join with a play). */
  fadeGameplaySound: boolean;
  /**
   * How long each side shows a held frame, video ms. At a join between plays, for a crossfade: a
   * handle that reaches past the play's extent (its start, or its end or fail) stops at that edge.
   * At a card join, for a crossfade and for a fade through black whose window is on the card's
   * side: the side that is not at its own time (the gameplay side of a window on the card's side
   * holds one frame for the whole window; a centred crossfade holds the card's last or first
   * moment for half of it, and the gameplay side for the part of its handle that is past the
   * play's extent). 0 when none, and for every other kind, a centred fade through black among
   * them (they use only the clips' own pictures).
   */
  hold: { left: number; right: number };
}

/** The length of a fast-forward over `gap` beatmap ms at `speed`, video ms, before shortening. */
function fastForwardLength(gap: number, speed: number, clockRate: number): number {
  const length = gap / (clockRate * (speed - 1));
  return Math.min(FAST_FORWARD_LIMITS.max, Math.max(FAST_FORWARD_LIMITS.min, length));
}

/** A join as played, without the holds (which need the play facts). */
export type Join = Omit<EffectiveTransition, 'hold'>;

/**
 * How a window shares itself between the two clips: the part of its length that lies before the
 * cut (on the left clip) and after it (on the right clip), as shares of the length.
 */
function sharesOf(join: JoinKind, align: TransitionAlign): { left: number; right: number } {
  if (join.kind === 'card' && join.card !== 'both' && align === 'card') {
    return join.card === 'left' ? { left: 1, right: 0 } : { left: 0, right: 1 };
  }
  return { left: 0.5, right: 0.5 };
}

/**
 * The joins of a track as played, by the id of each join's right clip. A window cannot reach past
 * either clip, nor into the window at a clip's other end: going left to right, each join gets at
 * most what is left of each clip for the part of the window that lies on it (the left clip's
 * length less the part of its own incoming window that lies on it; the whole right clip), so an
 * earlier cut keeps its length and a later one gives way. Below two frames of `frameMs` a
 * transition is a cut (`frameMs` 0: never).
 *
 * A join exists where two enabled clips that make one (`joinKind`) touch and the right one has a
 * `transitionIn`; a disabled clip is empty time, so the joins next to it do not exist.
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
    const kind = joinKind(left, right);
    const join =
      kind !== null &&
      (right.kind === 'gameplay' || right.kind === 'scene') &&
      right.transitionIn !== null &&
      !left.disabled &&
      !right.disabled &&
      Math.abs(left.start + clipDuration(left, clockRate) - right.start) <= TIME_EPSILON
        ? joinOf(left, right, kind, right.transitionIn, clockRate, frameMs, usedByLeft)
        : null;
    if (join !== null) joins.set(right.id, join);
    usedByLeft = join === null ? 0 : join.end - join.cut;
  }
  return joins;
}

function joinOf(
  left: Readonly<VideoClip>,
  right: Readonly<VideoClip>,
  kind: JoinKind,
  transition: Readonly<Transition>,
  clockRate: number,
  frameMs: number,
  usedByLeft: number,
): Join {
  const cut = right.start;
  const join: Join = {
    left: left.id,
    right: right.id,
    join: kind,
    cut,
    kind: 'cut',
    align: 'center',
    duration: 0,
    start: cut,
    end: cut,
    requested: 0,
    shortened: false,
    speed: null,
    fadeGameplaySound: false,
  };
  let requested: number;
  let align: TransitionAlign = 'center';
  switch (transition.kind) {
    case 'cut':
      return join;
    case 'fastForward': {
      // Only two plays can fast-forward over what lies between them.
      if (kind.kind !== 'play') return join;
      const gap = (right as GameplayClip).inPoint - (left as GameplayClip).outPoint;
      if (!(gap >= MIN_FAST_FORWARD_GAP_MS * clockRate)) return join;
      requested = fastForwardLength(gap, transition.speed, clockRate);
      break;
    }
    case 'timeJump':
      if (kind.kind !== 'play') return join;
      requested = transition.durationMs;
      break;
    default:
      requested = transition.durationMs;
      // A window can only lie on the card's side at a join with a card and a play.
      if (kind.kind === 'card' && kind.card !== 'both') align = transition.align;
  }
  // A length set under two frames is a cut by its own reasons; `requested` stays 0 then.
  if (requested < 2 * frameMs || !(requested > 0)) return join;
  const shares = sharesOf(kind, align);
  const leftRoom = clipDuration(left, clockRate) - usedByLeft;
  const rightRoom = clipDuration(right, clockRate);
  const duration = Math.min(
    requested,
    shares.left > 0 ? leftRoom / shares.left : Number.POSITIVE_INFINITY,
    shares.right > 0 ? rightRoom / shares.right : Number.POSITIVE_INFINITY,
  );
  const shortened = duration < requested;
  if (duration < 2 * frameMs || !(duration > 0)) return { ...join, requested, shortened };
  const speed =
    transition.kind === 'fastForward'
      ? 1 +
        ((right as GameplayClip).inPoint - (left as GameplayClip).outPoint) / (duration * clockRate)
      : null;
  return {
    ...join,
    kind: transition.kind,
    align,
    duration,
    start: cut - shares.left * duration,
    end: cut + shares.right * duration,
    requested,
    shortened,
    speed,
    fadeGameplaySound:
      kind.kind === 'card' && 'fadeGameplaySound' in transition
        ? transition.fadeGameplaySound
        : false,
  };
}

/**
 * The holds of a window (see {@link EffectiveTransition.hold}). `play` gives the extent a
 * gameplay clip's handle stops at.
 */
function holdsOf(
  join: Readonly<Join>,
  left: Readonly<VideoClip>,
  right: Readonly<VideoClip>,
  clockRate: number,
  play: PlayFacts['play'],
): { left: number; right: number } {
  const hold = { left: 0, right: 0 };
  // A fade through black shows one side at a time, each within its own time, so a centred one
  // holds nothing; on the card's side it holds the play's one frame.
  const heldFade = join.kind === 'fade' && join.join.kind === 'card' && join.align === 'card';
  if (join.kind !== 'crossfade' && !heldFade) return hold;
  const half = join.duration / 2;
  /** How long a gameplay clip's handle on the cut's side is held, being past the play's extent. */
  const heldHandle = (clip: Readonly<VideoClip>, side: 'left' | 'right'): number => {
    if (clip.kind !== 'gameplay') return half;
    if (side === 'left') {
      return Math.min(
        half,
        Math.max(0, (clip.outPoint + half * clockRate - playEnd(play)) / clockRate),
      );
    }
    return Math.min(
      half,
      Math.max(0, (play.start - (clip.inPoint - half * clockRate)) / clockRate),
    );
  };
  if (join.join.kind === 'play') {
    hold.left = heldHandle(left, 'left');
    hold.right = heldHandle(right, 'right');
    return hold;
  }
  if (join.align === 'card') {
    // The gameplay side holds one frame for the whole window.
    if (join.join.kind === 'card' && join.join.card === 'left') hold.right = join.duration;
    else hold.left = join.duration;
    return hold;
  }
  // Centred: each side holds for the part of the window that lies outside its own time.
  hold.left = left.kind === 'gameplay' ? heldHandle(left, 'left') : half;
  hold.right = right.kind === 'gameplay' ? heldHandle(right, 'right') : half;
  return hold;
}

/**
 * The transition into the clip `clipId` (a gameplay clip or a card) as it plays (see
 * {@link EffectiveTransition}); null when the clip has no join (no clip touching it on the left
 * that makes one, or either clip disabled). `frameMs` is the project's frame length (a
 * transition under two frames is a cut); the play facts give the extent a handle stops at.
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
  const left = track.clips.find((clip) => clip.id === join.left)!;
  const right = track.clips.find((clip) => clip.id === join.right)!;
  const hold = holdsOf(join, left, right, timeline.clockRate, context.facts.play);
  return { ...join, hold };
}
