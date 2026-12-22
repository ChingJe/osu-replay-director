/**
 * Starting or ending the video at a time (`startVideoAt`, `endVideoAt`): every unlocked track is
 * cut there, the opening cards stay in front and the results card goes to the new end.
 * `videoEndsRefusal` says whether either can be done; the edits and the interface both ask it.
 */

import { TIME_EPSILON, clipEnd } from '../clips.ts';
import type { EditTimeline } from '../edit-timeline.ts';
import { linkOf } from '../links.ts';
import { lengthLimits } from '../length-limits.ts';
import { playfieldClipsOf } from '../playfield-look.ts';
import { followSound, replayedEnd } from './card-song.ts';
import { endOf, placeOf, refuse, removeClips, snap, touch, trackLabel } from './draft.ts';
import type { AnyClip, AnyTrack, Draft } from './draft.ts';
import { trimClip } from './geometry.ts';
import type { Outcome } from './outcome.ts';
import { takeOut } from './ripple.ts';

export type VideoEnd = 'start' | 'end';

/** A card and the clips linked to it that go where it goes. */
interface Carried {
  readonly card: Extract<AnyClip, { kind: 'scene' }>;
  readonly track: AnyTrack;
  readonly with: ReadonlySet<string>;
  /** Whether the video shows the card; one switched off goes along, and the video ends where it starts. */
  readonly shown: boolean;
}

const near = (a: number, b: number): boolean => Math.abs(a - b) <= TIME_EPSILON;

const tracksOf = (timeline: Readonly<EditTimeline>): readonly AnyTrack[] => [
  ...timeline.video,
  ...timeline.audio,
];

/** Whether the video shows (or plays) `clip` of `track`. */
const shown = (track: Readonly<AnyTrack>, clip: Readonly<AnyClip>): boolean =>
  !clip.disabled && !(track.kind === 'video' && track.disabled);

/**
 * The clips linked to `card` that belong to it: its song, the background under it, a text over it.
 * Not the play and its sound, and not a clip that starts outside the card.
 */
function companions(timeline: Readonly<EditTimeline>, card: Carried['card']): Set<string> {
  const members = linkOf(timeline, card.id)?.clips ?? [];
  const end = card.start + card.duration;
  return new Set(
    tracksOf(timeline)
      .flatMap((track): AnyClip[] => track.clips)
      .filter(
        (clip) =>
          clip.id !== card.id &&
          members.includes(clip.id) &&
          !['playfield', 'fail', 'gameplayAudio'].includes(clip.kind) &&
          clip.start >= card.start - TIME_EPSILON &&
          clip.start < end - TIME_EPSILON,
      )
      .map((clip) => clip.id),
  );
}

/**
 * The results card the video ends with: the one that starts last, of those shown when there are
 * any. Null without one; one that is switched off on a locked track is none.
 */
function endingCard(timeline: Readonly<EditTimeline>): Carried | null {
  let found: Omit<Carried, 'with'> | null = null;
  for (const track of timeline.video) {
    for (const card of track.clips) {
      if (card.kind !== 'scene' || card.scene !== 'results') continue;
      const seen = shown(track, card);
      if (!seen && (track.locked || found?.shown === true)) continue;
      if (found !== null && found.shown === seen && card.start <= found.card.start) continue;
      found = { card, track, shown: seen };
    }
  }
  return found === null ? null : { ...found, with: companions(timeline, found.card) };
}

/** Where the last clip shown on an unlocked track ends. */
function unlockedEnd(timeline: Readonly<EditTimeline>): number {
  const ends = tracksOf(timeline)
    .filter((track) => !track.locked)
    .flatMap((track) => {
      const clips: AnyClip[] = track.clips;
      return clips
        .filter((clip) => shown(track, clip))
        .map((clip) => clipEnd(clip, timeline.clockRate));
    });
  return Math.max(0, ...ends);
}

/** `at`, or `edge` when the two are the same frame: a cut lands on the clip's edge itself. */
const onEdge = (at: number, edge: number, frameMs: number): number =>
  Math.abs(at - edge) < frameMs / 2 ? edge : at;

/** What ending the video at `at` makes of the clips that do not go with the card. */
interface EndPlan {
  readonly at: number;
  readonly card: Carried | null;
  /** The new end of a clip the cut leaves (its own when nothing changes); null: it goes. */
  endOf(track: Readonly<AnyTrack>, clip: Readonly<AnyClip>): number | null;
}

/**
 * The tracks end with the card when it lies over the play (`behind`), else where it starts; a
 * track that has a clip going with the card is cut where that clip starts (its song's: where the
 * card does). A clip that stopped
 * with the video before (at the card's start or end, or where its own track was cut) stops with
 * it again, so that a later end gives back what an earlier one took.
 */
function endPlan(timeline: Readonly<EditTimeline>, rawAt: number, frameMs: number): EndPlan {
  const card = endingCard(timeline);
  const at = card === null ? rawAt : onEdge(rawAt, card.card.start, frameMs);
  const rate = timeline.clockRate;
  const over = card?.shown === true && card.card.behind !== undefined;
  const cut = over ? at + card.card.duration : at;
  const was = card === null ? [unlockedEnd(timeline)] : [card.card.start, clipEnd(card.card, rate)];
  const moves = (id: string): boolean => id === card?.card.id || card?.with.has(id) === true;
  const cuts = new Map<string, { cut: number; was: readonly number[] }>();
  const cutOf = (track: Readonly<AnyTrack>): { cut: number; was: readonly number[] } => {
    let known = cuts.get(track.id);
    if (known === undefined) {
      const clips: readonly AnyClip[] = track.clips;
      const starts = clips.filter((clip) => moves(clip.id)).map((clip) => clip.start);
      const first = track.kind === 'audio' ? (card?.card.start ?? 0) : Math.min(...starts);
      known =
        card === null || starts.length === 0
          ? { cut, was }
          : { cut: Math.min(cut, first - card.card.start + at), was: [...was, first] };
      cuts.set(track.id, known);
    }
    return known;
  };
  return {
    at,
    card,
    endOf: (track, clip) => {
      const end = clipEnd(clip, rate);
      const own = cutOf(track);
      if (clip.start >= own.cut - TIME_EPSILON) return null;
      if (end > own.cut + TIME_EPSILON) return own.cut;
      if (!own.was.some((time) => near(time, end))) return end;
      const clips: readonly AnyClip[] = track.clips;
      const next = clips.find((other) => other.start > clip.start && !moves(other.id));
      const longest = clip.start + lengthLimits(clip, rate).maxVideoMs;
      const sounds = replayedEnd(clip, timeline);
      return Math.max(end, Math.min(own.cut, next?.start ?? Infinity, longest, sounds));
    },
  };
}

/**
 * Why the video cannot start (or end) at video time `at`; null when it can. `frameMs` is the
 * length of a frame: a time in the same frame as an edge is that edge.
 */
export function videoEndsRefusal(
  timeline: Readonly<EditTimeline>,
  at: number,
  which: VideoEnd,
  frameMs: number,
): string | null {
  const plays = playfieldClipsOf(timeline);
  if (plays.length === 0) return 'No gameplay on the timeline';
  const start = Math.min(...plays.map((clip) => clip.start));
  const outside = 'Move the playhead into the play';
  if (which === 'start') {
    if (at < start + frameMs / 2) return outside;
    const card = endingCard(timeline);
    if (card?.shown === true && at > card.card.start - frameMs / 2) {
      return 'The Results card has already started here';
    }
    const end = Math.max(...plays.map((clip) => clipEnd(clip, timeline.clockRate)));
    return at > end - frameMs / 2 ? outside : null;
  }
  const plan = endPlan(timeline, at, frameMs);
  if (plan.card?.track.locked === true) return 'The Results track is locked';
  if (endsAlready(timeline, plan)) return 'The video already ends here';
  return at < start + frameMs / 2 ? outside : null;
}

/** Whether `plan` changes no clip. */
function endsAlready(timeline: Readonly<EditTimeline>, plan: EndPlan): boolean {
  const { card, at } = plan;
  if (card !== null && !near(at, card.card.start)) return false;
  return tracksOf(timeline).every((track) => {
    const clips: readonly AnyClip[] = track.locked ? [] : track.clips;
    return clips.every((clip) => {
      if (clip.id === card?.card.id || card?.with.has(clip.id) === true) return true;
      const end = plan.endOf(track, clip);
      return end !== null && near(end, clipEnd(clip, timeline.clockRate));
    });
  });
}

/** How long the picture takes to go at the end of the card: its transition there, or its fade. */
function cardFadeOut(card: Carried): number {
  const { card: clip, track } = card;
  const transitions = track.kind === 'video' ? track.transitions : [];
  const last = transitions.find(({ at }) => at.edge === 'end' && at.clip === clip.id);
  return Math.max(clip.fadeOutMs, last?.durationMs ?? 0);
}

/** The labels of the locked tracks that run on past the end of every unlocked one. */
export function lockedPastEnd(timeline: Readonly<EditTimeline>): string[] {
  const end = unlockedEnd(timeline);
  return tracksOf(timeline)
    .filter((track) => {
      const clips: readonly AnyClip[] = track.locked ? track.clips : [];
      return clips.some(
        (clip) => shown(track, clip) && clipEnd(clip, timeline.clockRate) > end + TIME_EPSILON,
      );
    })
    .map((track) => trackLabel(timeline, track, true));
}

/** Ends the video at `at`: cuts every unlocked track and moves the results card there. */
export function endVideoAt(draft: Draft, rawAt: number): Outcome {
  const at = snap(draft, rawAt);
  const refusal = videoEndsRefusal(draft.tl, at, 'end', draft.ctx.frameMs);
  if (refusal !== null) refuse(refusal);
  const plan = endPlan(draft.before, at, draft.ctx.frameMs);
  const { card } = plan;
  const fadeOut = card === null ? 0 : cardFadeOut(card);
  const oldEnd = card === null ? 0 : endOf(draft, card.card);
  const newEnd = card === null ? plan.at : plan.at + card.card.duration;
  const gone = new Set<string>();
  for (const track of tracksOf(draft.before)) {
    if (track.locked) continue;
    for (const was of track.clips) {
      const { clip } = placeOf(draft, was.id);
      const end = endOf(draft, was);
      if (was.id === card?.card.id || card?.with.has(was.id) === true) {
        touch(draft, was.id);
        clip.start += plan.at - card.card.start;
        if (endOf(draft, clip) > newEnd + TIME_EPSILON) {
          trimClip(draft, clip, 'end', newEnd, 'own');
        }
        continue;
      }
      const to = plan.endOf(track, was);
      if (to === null) {
        touch(draft, clip.id);
        gone.add(clip.id);
        continue;
      }
      if (!near(to, end)) {
        touch(draft, clip.id);
        trimClip(draft, clip, 'end', to, 'own');
      }
      // The sound goes with the picture where both end with the card, and nowhere else.
      if (track.kind !== 'audio' || fadeOut === 0) continue;
      if (near(to, newEnd)) {
        touch(draft, clip.id);
        clip.fadeOutMs = Math.max(
          clip.fadeOutMs,
          Math.min(fadeOut, to - clip.start - clip.fadeInMs),
        );
      } else if (near(end, oldEnd) && near(clip.fadeOutMs, fadeOut)) {
        touch(draft, clip.id);
        clip.fadeOutMs = 0;
      }
    }
  }
  removeClips(draft, gone);
  if (card !== null) followSound(draft, card.card, { start: plan.at, end: newEnd }, card.with);
  return { label: 'End video here' };
}

/**
 * Starts the video at `at`: takes the time from the start of the play to `at` out of every unlocked
 * track. The opening cards and what goes with them stay where they are, whole.
 */
export function startVideoAt(draft: Draft, rawAt: number): Outcome {
  const at = snap(draft, rawAt);
  const refusal = videoEndsRefusal(draft.tl, at, 'start', draft.ctx.frameMs);
  if (refusal !== null) refuse(refusal);
  const start = Math.min(...playfieldClipsOf(draft.tl).map((clip) => clip.start));
  const kept = new Set<string>();
  for (const { clips } of draft.tl.video) {
    for (const clip of clips) {
      if (clip.kind !== 'scene' || clip.scene === 'results' || clip.start >= at) continue;
      kept.add(clip.id);
      for (const id of companions(draft.tl, clip)) kept.add(id);
    }
  }
  // A clip that starts in the time taken is trimmed to what is left of it, so that it keeps its
  // way in (the play's dissolve out of the opening card) and its links.
  for (const track of tracksOf(draft.tl)) {
    if (track.locked) continue;
    for (const { id } of track.clips) {
      const { clip } = placeOf(draft, id);
      const inside = clip.start >= start - TIME_EPSILON && clip.start < at - TIME_EPSILON;
      if (kept.has(id) || !inside || endOf(draft, clip) <= at + TIME_EPSILON) continue;
      touch(draft, id);
      trimClip(draft, clip, 'start', at, 'own');
    }
  }
  takeOut(draft, { start, end: at }, 'Start video here', kept);
  return { label: 'Start video here' };
}
