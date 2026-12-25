import { TIME_EPSILON, clipEnd } from '../clips.ts';
import type { EditTimeline } from '../edit-timeline.ts';
import { shown } from '../card-backgrounds.ts';
import { linkOf } from '../links.ts';
import { lengthLimits } from '../length-limits.ts';
import { EDIT_LIMITS } from '../limits.ts';
import { ELEMENT_TYPE_INFO } from '../../styles/element-types.ts';
import { playfieldClipsOf } from '../playfield-look.ts';
import { startsBeforePlayIsOver } from '../final-tag.ts';
import { followSound, replayedEnd } from './card-song.ts';
import {
  dropLinksOf,
  endOf,
  newId,
  placeOf,
  refuse,
  removeClips,
  snap,
  sortLinks,
  touch,
  trackLabel,
} from './draft.ts';
import type { AnyClip, AnyTrack, Draft } from './draft.ts';
import { trimClip } from './geometry.ts';
import type { Outcome } from './outcome.ts';
import { takeOut } from './ripple.ts';
import { playOf } from '../plays.ts';
import { stepWithPlay } from '../replay.ts';

export type VideoEnd = 'start' | 'end';

interface Span {
  readonly start: number;
  readonly end: number;
}

export interface Carried {
  readonly card: Extract<AnyClip, { kind: 'scene' }>;
  readonly track: AnyTrack;
  readonly with: ReadonlySet<string>;
  /** False: the card is switched off; it goes along, and the video ends where it starts. */
  readonly shown: boolean;
}

const near = (a: number, b: number): boolean => Math.abs(a - b) <= TIME_EPSILON;

export const tracksOf = (timeline: Readonly<EditTimeline>): readonly AnyTrack[] => [
  ...timeline.video,
  ...timeline.audio,
];

/** What of the card's link goes with it: a play can be linked too, and stays. */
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

/** The one the video ends with first: the last to start, of those shown when there are any. */
export function resultsCards(timeline: Readonly<EditTimeline>): Carried[] {
  const found = timeline.video.flatMap((track) =>
    track.clips.flatMap((card): Carried[] => {
      if (card.kind !== 'scene' || card.scene !== 'results') return [];
      const seen = shown(track, card);
      if (!seen && track.locked) return [];
      return [{ card, track, shown: seen, with: companions(timeline, card) }];
    }),
  );
  return found.sort((a, b) => Number(b.shown) - Number(a.shown) || b.card.start - a.card.start);
}

function unlockedEnd(timeline: Readonly<EditTimeline>, until = Infinity): number {
  const ends = tracksOf(timeline)
    .filter((track) => !track.locked)
    .flatMap((track) => {
      const clips: AnyClip[] = track.clips;
      return clips
        .filter((clip) => shown(track, clip) && clip.start < until - TIME_EPSILON)
        .map((clip) => clipEnd(clip, timeline.clockRate));
    });
  return Math.max(0, ...ends);
}

/** `at`, or `edge` when the two are the same frame: a cut lands on the clip's edge itself. */
const onEdge = (at: number, edge: number, frameMs: number): number =>
  Math.abs(at - edge) < frameMs / 2 ? edge : at;

export function belongsToPlay(clip: Readonly<AnyClip>, plays: readonly Span[]): boolean {
  switch (clip.kind) {
    case 'playfield':
    case 'fail':
    case 'gameplayAudio':
    case 'storyboard':
    case 'storyboardAudio':
      return true;
    case 'element':
      return !ELEMENT_TYPE_INFO[clip.type].userAdded;
    case 'background':
      return plays.some(
        (play) =>
          play.start < clip.start + clip.duration - TIME_EPSILON &&
          play.end > clip.start + TIME_EPSILON,
      );
    default:
      return false;
  }
}

/** Whether a background of the card's link starts with it once it does at `at`; one on a locked track stays. */
function bringsBackground(
  timeline: Readonly<EditTimeline>,
  { card, with: along }: Carried,
  at: number,
): boolean {
  const linked = linkOf(timeline, card.id)?.clips ?? [];
  return timeline.video.some((track) =>
    track.clips.some((clip) => {
      if (clip.kind !== 'background' || !shown(track, clip)) return false;
      if (track.locked) return linked.includes(clip.id) && near(clip.start, at);
      return along.has(clip.id) && near(clip.start, card.start);
    }),
  );
}

interface EndPlan {
  readonly at: number;
  readonly card: Carried | null;
  /** The new end of a clip the cut leaves (its own when nothing changes); null: it goes. */
  endOf(track: Readonly<AnyTrack>, clip: Readonly<AnyClip>): number | null;
}

/**
 * The tracks end with the card when it lies over the play (it has `behind`, or brings no background
 * of its own), else where it starts, and one with a clip that goes with the card where that starts.
 * Only what goes with the play grows again.
 */
export function endPlan(
  timeline: Readonly<EditTimeline>,
  rawAt: number,
  frameMs: number,
  card: Carried | null = resultsCards(timeline)[0] ?? null,
): EndPlan {
  const at = card === null ? rawAt : onEdge(rawAt, card.card.start, frameMs);
  const rate = timeline.clockRate;
  const over =
    card?.shown === true &&
    (card.card.behind !== undefined || !bringsBackground(timeline, card, at));
  const cut = over ? at + card.card.duration : at;
  // What ends at `at` grows the first time, so that a second time finds nothing to do.
  const was =
    card === null ? [unlockedEnd(timeline, at)] : [at, card.card.start, clipEnd(card.card, rate)];
  const plays = playfieldClipsOf(timeline).map((play) => ({
    start: play.start,
    end: clipEnd(play, rate),
  }));
  const grows = (clip: Readonly<AnyClip>): boolean =>
    belongsToPlay(clip, plays) || plays.some((play) => near(play.start, clip.start));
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
      if (!own.was.some((time) => near(time, end)) || !grows(clip)) return end;
      const clips: readonly AnyClip[] = track.clips;
      const next = clips.find((other) => other.start > clip.start && !moves(other.id));
      const longest = clip.start + lengthLimits(clip, rate).maxVideoMs;
      const sounds = replayedEnd(clip, timeline);
      return Math.max(end, Math.min(own.cut, next?.start ?? Infinity, longest, sounds));
    },
  };
}

/** Null when it can. A time in the same frame (`frameMs` long) as an edge is that edge. */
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
    const [card] = resultsCards(timeline);
    if (card?.shown === true && at > card.card.start - frameMs / 2) {
      return 'The Results card has already started here';
    }
    const end = Math.max(...plays.map((clip) => clipEnd(clip, timeline.clockRate)));
    return at > end - frameMs / 2 ? outside : null;
  }
  const plan = endPlan(timeline, at, frameMs);
  if (plan.card?.track.locked === true) return 'The Results track is locked';
  // Another results card can start later in what is left: the video still ends with this one.
  const there = resultsCards(timeline).filter(
    ({ card }) => Math.abs(card.start - at) < frameMs / 2,
  );
  const plans = [plan, ...there.map((card) => endPlan(timeline, at, frameMs, card))];
  if (plans.some((each) => endsAlready(timeline, each))) return 'The video already ends here';
  return at < start + frameMs / 2 ? outside : null;
}

function endsAlready(timeline: Readonly<EditTimeline>, plan: EndPlan): boolean {
  const { card, at } = plan;
  if (card !== null && !near(at, card.card.start)) return false;
  const replay = card?.card.replay;
  if (
    replay !== undefined &&
    !near(replay.inPoint, stepWithPlay(timeline, card!.card.start, playOf(card!.card)))
  ) {
    return false;
  }
  return tracksOf(timeline).every((track) => {
    const clips: readonly AnyClip[] = track.locked ? [] : track.clips;
    return clips.every((clip) => {
      if (clip.id === card?.card.id || card?.with.has(clip.id) === true) return true;
      const end = plan.endOf(track, clip);
      return end !== null && near(end, clipEnd(clip, timeline.clockRate));
    });
  });
}

export function cardFadeOut(card: Carried): number {
  const { card: clip, track } = card;
  const transitions = track.kind === 'video' ? track.transitions : [];
  const last = transitions.find(({ at }) => at.edge === 'end' && at.clip === clip.id);
  return Math.max(clip.fadeOutMs, last?.durationMs ?? 0);
}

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

/**
 * Takes the clips the card came to lie over out of its link, into one of their own: it left them
 * where they were, and as its own they would change the end when the video is ended here again.
 */
function dropStrays(draft: Draft, { card, with: along }: Carried): void {
  const { clip } = placeOf(draft, card.id);
  if (clip.kind !== 'scene') return;
  const strays = [...companions(draft.tl, clip)].filter(
    (id) => !along.has(id) && !placeOf(draft, id).track.locked,
  );
  if (strays.length === 0) return;
  const fadesLinked = linkOf(draft.tl, card.id)!.fadesLinked;
  dropLinksOf(draft, new Set(strays));
  if (strays.length < 2 || draft.tl.links.length >= EDIT_LIMITS.links) return;
  const clips = strays.sort();
  draft.tl.links.push({ id: newId(draft, `link-${clips[0]!}`), clips, fadesLinked });
  sortLinks(draft);
}

/** What the card shows of the play at its new place: the same moment, and whether that is before the end. */
function settleResult(draft: Draft, was: Carried['card']): void {
  const { clip } = placeOf(draft, was.id);
  if (clip.kind !== 'scene') return;
  if (clip.replay !== undefined) {
    clip.replay.inPoint = stepWithPlay(draft.tl, clip.start, playOf(clip));
  }
  const { facts } = draft.ctx;
  if (
    !startsBeforePlayIsOver(draft.before, was, facts) &&
    startsBeforePlayIsOver(draft.tl, clip, facts)
  ) {
    clip.finalTag = true;
  }
}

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
      } else if (!near(to, end) && near(end, oldEnd) && near(clip.fadeOutMs, fadeOut)) {
        touch(draft, clip.id);
        clip.fadeOutMs = 0;
      }
    }
  }
  removeClips(draft, gone);
  if (card !== null) {
    dropStrays(draft, card);
    settleResult(draft, card.card);
    followSound(draft, card.card, { start: plan.at, end: newEnd }, card.with);
  }
  return { label: 'End video here' };
}

export function startVideoAt(draft: Draft, rawAt: number): Outcome {
  const at = snap(draft, rawAt);
  const refusal = videoEndsRefusal(draft.tl, at, 'start', draft.ctx.frameMs);
  if (refusal !== null) refuse(refusal);
  const start = Math.min(...playfieldClipsOf(draft.tl).map((clip) => clip.start));
  const kept = new Set<string>();
  for (const { clips } of draft.tl.video) {
    for (const clip of clips) {
      if (clip.kind !== 'scene' || clip.scene === 'results' || clip.start > start + TIME_EPSILON)
        continue;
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
