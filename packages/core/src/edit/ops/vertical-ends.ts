/** How a video made vertical opens and ends: in the play, with the cards over it. */

import { behindField } from '../../scenes/card-behind.ts';
import type { CardBehind } from '../../scenes/card-behind.ts';
import { backgroundsOfCards, shown } from '../card-backgrounds.ts';
import { TIME_EPSILON, clipEnd, fitFades } from '../clips.ts';
import type {
  EditTimeline,
  PlayfieldClip,
  SceneClip,
  VideoClip,
  VideoTrack,
} from '../edit-timeline.ts';
import { linkOf } from '../links.ts';
import { cardMusicId, sceneBackgroundId } from '../build-timeline.ts';
import { SCENE_CLIP_LIMITS } from '../limits.ts';
import { PLAY_TAIL_MS, playEnd } from '../play-facts.ts';
import { playfieldClipsOf } from '../playfield-look.ts';
import { factsOf, playOf } from '../plays.ts';
import { specAt } from '../rule-transitions.ts';
import type { TransitionSpec } from '../rules.ts';
import { slotsOf } from '../settle-transitions.ts';
import { isCut, transitionWriter } from '../transition-writer.ts';
import { applyEdit, applyToDraft } from './apply-edit.ts';
import { endOf, placeOf, removeClips, touch } from './draft.ts';
import type { AnyClip, AnyTrack, Draft } from './draft.ts';
import { trimClip } from './geometry.ts';
import { takeOut } from './ripple.ts';
import type { EditContext, EditResult } from './timeline-edit.ts';
import { belongsToPlay, cardFadeOut, endPlan, resultsCards, tracksOf } from './video-ends.ts';
import type { Carried } from './video-ends.ts';

const BEATMAP_CARD_MS = 2000;
const RESULTS_CARD_MS = 5000;

interface PlacedCard {
  readonly clip: SceneClip;
  readonly track: VideoTrack;
}

interface Opening {
  /** Where the play starts. */
  readonly start: number;
  /** The card that stays, and how long; null when there is none. */
  readonly card: (PlacedCard & { readonly length: number }) | null;
  /** How the last card made way for the play. */
  readonly out: TransitionSpec | null;
  readonly gone: ReadonlySet<string>;
}

/** Whether `track` has a play, which then cannot run on under a card there. */
export const holdsPlay = (track: Readonly<VideoTrack>): boolean =>
  track.clips.some(({ kind }) => kind === 'playfield');

const timelineOf = (result: EditResult): EditTimeline | null =>
  result.ok ? result.timeline : null;

function shownPlays(timeline: Readonly<EditTimeline>): PlayfieldClip[] {
  return playfieldClipsOf({
    video: timeline.video.map((track) => ({
      ...track,
      clips: track.clips.filter((clip) => shown(track, clip)),
    })),
  });
}

/** The cards before the play; null when one is not surely where the app put it. */
function openingCards(timeline: Readonly<EditTimeline>, start: number): PlacedCard[] | null {
  const cards: PlacedCard[] = [];
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'scene' || clip.start >= start - TIME_EPSILON) continue;
      const over = clipEnd(clip, timeline.clockRate) > start + TIME_EPSILON;
      if (clip.scene === 'results' || over || holdsPlay(track)) return null;
      cards.push({ clip, track });
    }
  }
  return cards;
}

/** Whether `clip` came with one of the opening `cards`: linked to it, or as the rules lay it under it. */
function cameWith(
  timeline: Readonly<EditTimeline>,
  clip: Readonly<AnyClip>,
  cards: readonly PlacedCard[],
): boolean {
  if (clip.kind !== 'background' && clip.kind !== 'song') return false;
  const linked = linkOf(timeline, clip.id)?.clips ?? [];
  return cards.some(({ clip: card }) => {
    if (linked.includes(card.id)) return true;
    const rate = timeline.clockRate;
    const under =
      Math.abs(clip.start - card.start) <= TIME_EPSILON &&
      Math.abs(clipEnd(clip, rate) - clipEnd(card, rate)) <= TIME_EPSILON;
    const own = clip.kind === 'background' ? sceneBackgroundId(card.id) : cardMusicId(card.id);
    return under && clip.id === own;
  });
}

/** Null when something of the user's is before the play, or a card has no room over it. */
function openingOf(timeline: Readonly<EditTimeline>): Opening | null {
  const rate = timeline.clockRate;
  const plays = shownPlays(timeline);
  if (plays.length === 0) return null;
  const start = Math.min(...plays.map((play) => play.start));
  const cards = openingCards(timeline, start);
  if (cards === null) return null;
  const gone = new Set<string>();
  for (const track of tracksOf(timeline)) {
    if (track.locked && track.clips.length > 0) return null;
    for (const clip of track.clips) {
      if (clip.kind === 'scene' || clip.start >= start - TIME_EPSILON) continue;
      if (!cameWith(timeline, clip, cards)) return null;
      if (clipEnd(clip, rate) <= start + TIME_EPSILON) gone.add(clip.id);
      else if (clip.kind === 'song') return null;
    }
  }
  cards.sort((a, b) => a.clip.start - b.clip.start);
  const beatmaps = cards.filter(({ clip }) => clip.scene === 'beatmapCard');
  const kept = beatmaps.find(({ clip, track }) => shown(track, clip)) ?? beatmaps[0];
  for (const { clip } of cards) if (clip !== kept?.clip) gone.add(clip.id);
  const last = cards.reduce<PlacedCard | null>(
    (a, b) => (a === null || clipEnd(b.clip, rate) > clipEnd(a.clip, rate) ? b : a),
    null,
  );
  const out = last === null ? null : specAt(last.track, last.clip, 'end');
  if (kept === undefined) return { start, card: null, out, gone };
  const next = kept.track.clips.filter(({ id }) => id !== kept.clip.id && !gone.has(id));
  const room = Math.min(
    Math.max(...plays.map((play) => clipEnd(play, rate))),
    ...next.map((clip) => clip.start),
  );
  const length = Math.min(BEATMAP_CARD_MS, kept.clip.duration, room - start);
  if (length < SCENE_CLIP_LIMITS.min) return null;
  return { start, card: { ...kept, length }, out, gone };
}

/** The play's first frame is whole; the elements keep their way in, as the card is not over them yet. */
function startWhole(draft: Draft): void {
  const { tl } = draft;
  const ways: number[] = [];
  for (const track of tl.video) {
    const first = new Set(
      track.clips
        .filter(
          (clip) =>
            clip.start <= TIME_EPSILON && (clip.kind === 'playfield' || clip.kind === 'background'),
        )
        .map((clip) => clip.id),
    );
    track.transitions = track.transitions.filter(({ at, durationMs }) => {
      if (at.edge !== 'start' || !first.has(at.clip)) return true;
      ways.push(durationMs);
      return false;
    });
  }
  for (const { clips } of tl.audio) {
    for (const clip of clips) {
      if (clip.kind !== 'gameplayAudio' || clip.start > TIME_EPSILON) continue;
      // Of another length it is a fade the user gave the sound.
      if (ways.some((ms) => Math.abs(ms - clip.fadeInMs) <= TIME_EPSILON)) clip.fadeInMs = 0;
    }
  }
}

function placeCard(draft: Draft, card: NonNullable<Opening['card']>): void {
  const { clip } = touch(draft, card.clip.id);
  if (clip.kind !== 'scene') return;
  trimClip(draft, clip, 'end', clip.start + card.length, 'own');
  clip.start = 0;
  delete clip.behind;
}

/** A dip to black would darken the play under the card. */
function fadeCard(draft: Draft, { clip: was, track: from }: PlacedCard, out: Opening['out']): void {
  const { clip, track } = placeOf(draft, was.id);
  if (track.kind !== 'video' || clip.kind !== 'scene') return;
  const own = [`${was.id}:start`, `${was.id}:end`];
  const wayIn = from.transitions.find(({ at }) => at.edge === 'start' && at.clip === was.id);
  track.transitions = track.transitions.filter(
    ({ at }) => !slotsOf(at).some((slot) => own.includes(slot)),
  );
  const { edge } = transitionWriter(draft.tl);
  if (out !== null && isCut(track, clip, 'end', draft.tl.clockRate)) {
    clip.fadeOutMs = Math.max(clip.fadeOutMs, out.durationMs);
    fitFades(clip, clip.duration);
  }
  if (wayIn?.kind === 'crossDissolve') edge({ track, clip }, 'start', wayIn, 'intro-in');
  if (out !== null) edge({ track, clip }, 'end', { ...out, kind: 'crossDissolve' }, 'intro-out');
}

/**
 * `timeline` from the play's first frame, the beatmap card `card` over it; `taken` is the time that
 * went, ms. Null when it has to open as it does.
 */
export function openedOnPlay(
  timeline: Readonly<EditTimeline>,
  context: Readonly<EditContext>,
): { timeline: EditTimeline; taken: number; card: string | null } | null {
  const opening = openingOf(timeline);
  if (opening === null) return null;
  const { start, card, out, gone } = opening;
  const label = 'Start with the play';
  const opened = timelineOf(
    applyToDraft(timeline, context, (draft) => {
      removeClips(draft, gone);
      if (card !== null) placeCard(draft, card);
      if (start > TIME_EPSILON) {
        takeOut(
          draft,
          { start: 0, end: start },
          label,
          new Set(card === null ? [] : [card.clip.id]),
        );
      }
      startWhole(draft);
      if (card !== null) fadeCard(draft, card, out);
      return { label };
    }),
  );
  return opened && { timeline: opened, taken: start, card: card?.clip.id ?? null };
}

/** Where the last object is over and judged, video ms, on the frame grid; null when `play` is cut before its end. */
function lastObjectOver(
  timeline: Readonly<EditTimeline>,
  play: Readonly<PlayfieldClip>,
  { facts, frameMs }: Readonly<EditContext>,
): number | null {
  const own = factsOf(facts, playOf(play));
  const end = playEnd(own.play);
  if (Math.abs(play.outPoint - end) > frameMs * timeline.clockRate) return null;
  const objects = own.play.end - PLAY_TAIL_MS * timeline.clockRate;
  const over = Math.min(end, Math.max(objects, own.decidedAt ?? objects, play.inPoint));
  const at = play.start + (over - play.inPoint) / timeline.clockRate;
  return Math.ceil(at / frameMs - 1e-6) * frameMs;
}

interface NewEnd {
  /** Where the last object is over, or the play failed. */
  readonly over: number;
  /** The most a locked track may reach. */
  readonly locked: number;
  endOf(track: Readonly<AnyTrack>, clip: Readonly<AnyClip>): number | null;
}

/** A clip along the whole video, which ends with it: from before `over` to the end of `card` at least. */
function runsAlong(
  clip: Readonly<AnyClip>,
  over: number,
  { rate, cardEnd, frameMs }: { rate: number; cardEnd: number; frameMs: number },
): boolean {
  return clip.start < over - TIME_EPSILON && clipEnd(clip, rate) >= cardEnd - frameMs;
}

/** Whether something of the user's, so all that is not surely the play's or the card's, loses a part of itself. */
function losesClips(
  timeline: Readonly<EditTimeline>,
  { card, with: carried }: Carried,
  frameMs: number,
  { over, locked, endOf: newEndOf }: NewEnd,
): boolean {
  const rate = timeline.clockRate;
  const cardEnd = clipEnd(card, rate);
  const plays = playfieldClipsOf(timeline).map((play) => ({
    start: play.start,
    end: clipEnd(play, rate),
  }));
  return tracksOf(timeline).some((track) =>
    track.clips.some((clip) => {
      if (clip.id === card.id) return false;
      const end = clipEnd(clip, rate);
      if (carried.has(clip.id)) {
        const own = clip.kind === 'background' || clip.kind === 'song';
        return !own && end > card.start + RESULTS_CARD_MS + TIME_EPSILON;
      }
      if (track.locked) return end > locked + TIME_EPSILON;
      const to = newEndOf(track, clip);
      if (to !== null && to >= end - TIME_EPSILON) return false;
      if (belongsToPlay(clip, plays) && end <= card.start + frameMs) return false;
      return !runsAlong(clip, over, { rate, cardEnd, frameMs });
    }),
  );
}

/** The results card after the failure effect at its new length, and the video ending with it. */
function resultsAfterFailure(
  timeline: Readonly<EditTimeline>,
  context: Readonly<EditContext>,
  found: Carried,
  over: number,
): EditTimeline | null {
  const { card } = found;
  const rate = timeline.clockRate;
  const newEnd = card.start + Math.min(card.duration, RESULTS_CARD_MS);
  const endOfClip = (clip: Readonly<AnyClip>): number => Math.min(clipEnd(clip, rate), newEnd);
  const end: NewEnd = {
    over,
    locked: newEnd,
    endOf: (_, clip) => (clip.start >= newEnd - TIME_EPSILON ? null : endOfClip(clip)),
  };
  if (losesClips(timeline, found, context.frameMs, end)) return null;
  const fade = cardFadeOut(found);
  const label = 'End with the results';
  return timelineOf(
    applyToDraft(timeline, context, (draft) => {
      shorten(draft, found);
      for (const { kind, clips } of tracksOf(timeline)) {
        for (const was of clips) {
          if (
            was.id === card.id ||
            found.with.has(was.id) ||
            clipEnd(was, rate) <= newEnd + TIME_EPSILON
          )
            continue;
          const { clip } = touch(draft, was.id);
          trimClip(draft, clip, 'end', newEnd, 'own');
          if (kind === 'video') continue;
          const room = newEnd - clip.start - clip.fadeInMs;
          clip.fadeOutMs = Math.max(clip.fadeOutMs, Math.min(fade, room));
        }
      }
      return { label };
    }),
  );
}

function shorten(draft: Draft, { card, with: carried }: Carried): SceneClip {
  const to = card.start + RESULTS_CARD_MS;
  for (const id of [card.id, ...carried]) {
    const { clip } = touch(draft, id);
    if (clip.start < to && endOf(draft, clip) > to + TIME_EPSILON) {
      trimClip(draft, clip, 'end', to, 'own');
    }
  }
  const made = placeOf(draft, card.id).clip as SceneClip;
  made.finalTag = true;
  return made;
}

/**
 * `timeline` with its results card over the end of the play, or right after the failure effect.
 * Null when it has to end as it does: the user moved the card, the play cannot run on under it, or
 * something would be cut.
 */
export function resultsOverPlay(
  timeline: Readonly<EditTimeline>,
  context: Readonly<EditContext>,
  behindOf: (card: Readonly<SceneClip>) => Readonly<CardBehind>,
): EditTimeline | null {
  const rate = timeline.clockRate;
  const { frameMs } = context;
  const [found] = resultsCards(timeline);
  if (found?.shown !== true) return null;
  const { card } = found;
  const follows = (clip: Readonly<VideoClip>): boolean =>
    Math.abs(clipEnd(clip, rate) - card.start) <= frameMs + TIME_EPSILON;
  const play = shownPlays(timeline).find(follows);
  const at = play === undefined ? null : lastObjectOver(timeline, play, context);
  if (context.facts.first.play.failTime !== null) {
    const effect = timeline.video
      .flatMap((track) => track.clips.filter((clip) => shown(track, clip)))
      .find((clip) => clip.kind === 'fail' && follows(clip));
    const over = effect?.start ?? (at === null ? null : card.start);
    return over === null ? null : resultsAfterFailure(timeline, context, found, over);
  }
  if (play === undefined || at === null) return null;
  const placed = timelineOf(
    applyToDraft(timeline, context, (draft) => {
      Object.assign(shorten(draft, found), behindField(behindOf(card)));
      const under = backgroundsOfCards(timeline).get(card.id);
      if (under !== undefined) {
        touch(draft, under);
        removeClips(draft, new Set([under]));
      }
      return { label: 'End with the results' };
    }),
  );
  if (placed === null) return null;
  const plan = endPlan(placed, at, frameMs);
  const track = timeline.video.find(({ clips }) => clips.some(({ id }) => id === play.id))!;
  const under = plan.endOf(track, play) ?? 0;
  if (under < plan.at + (plan.card?.card.duration ?? 0) - frameMs) return null;
  const end: NewEnd = { over: at, locked: plan.at, endOf: plan.endOf };
  if (losesClips(timeline, found, frameMs, end)) return null;
  return timelineOf(applyEdit(placed, { op: 'endVideoAt', at }, context));
}
