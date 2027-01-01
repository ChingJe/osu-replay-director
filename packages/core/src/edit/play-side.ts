/**
 * The play follows the cards' transitions: where a card fades out into the play, the picture of
 * the play (the playfield and the elements that start with it) fades in after it, and where the play
 * fades into the results card, the picture fades out before it; the play's sound fades in as the
 * intro does. Written once, when a time line is laid out, from the cards' transitions (the
 * rules' `intro.out` and `results.in`); a time line keeps them as transitions and fades of its
 * own, so editing the card's transition later changes nothing here. A layout preset applied to a
 * time line that exists writes them only on the tracks it adds (`withPlaySideOnTracks`), from
 * the transitions the time line's cards have then.
 */

import { copyData } from '../field-checks.ts';
import { clipEnd, fitFades, TIME_EPSILON } from './clips.ts';
import type { EditTimeline, VideoClip, VideoTrack } from './edit-timeline.ts';
import { cardsOf, introEnds, ruleTransitionsOf } from './rule-transitions.ts';
import type { TimelineRules, TransitionSpec } from './rules.ts';
import { structureTracks } from './structure-tracks.ts';
import { timelineStructure } from './preset-tracks.ts';
import { isCut, transitionWriter } from './transition-writer.ts';

/** The transitions of a time line's rules the play follows. */
export type PlaySideRules = Pick<TimelineRules['transitions'], 'intro' | 'results'>;

/**
 * What the play fades with at its start and at its end: the transition of the card before it
 * (the intro's `out`) and of the card after it (the results' `in`), as a dissolve of the same
 * length: the clip itself fades, as a dip would darken every track below it, compounding on
 * the many tracks the elements are on. Null where there is no such card (or it is switched
 * off, its time blank), the rule has no transition there, or the play failed (no results card
 * follows the play, the failure effect does).
 */
function playSideSpecs(
  timeline: Readonly<EditTimeline>,
  transitions: Readonly<PlaySideRules>,
  play: { playEnd: number; end: number },
): { start: TransitionSpec | null; end: TransitionSpec | null } {
  const dissolve = (spec: TransitionSpec | null): TransitionSpec | null =>
    spec === null ? null : { kind: 'crossDissolve', durationMs: spec.durationMs };
  const intro = introEnds(timeline)?.last;
  const results = cardsOf(timeline, ['results'])[0];
  const passed = Math.abs(play.end - play.playEnd) <= TIME_EPSILON;
  return {
    start: intro === undefined || intro.clip.disabled ? null : dissolve(transitions.intro.out),
    end:
      results === undefined || results.clip.disabled || !passed
        ? null
        : dissolve(transitions.results.in),
  };
}

/** Whether `clip` shows the play: the playfield, or an element that reads the replay. */
function showsPlay(clip: Readonly<VideoClip>): boolean {
  return clip.kind === 'playfield' || (clip.kind === 'element' && clip.replay !== null);
}

/** A clip's edge the play's fades go on. */
interface PlaySideEdge {
  track: VideoTrack;
  clip: VideoClip;
  side: 'start' | 'end';
}

/**
 * The edges of the clips that show the play, on every track but the background and the cards:
 * the start of each that starts where the play does, the end of each that ends where the play's
 * picture does (the playfield's end, not the failure effect's). An edge that is up against another
 * clip, as the playfield's end is against the failure effect, is a cut and is not one of them.
 */
function playSideEdges(timeline: Readonly<EditTimeline>): PlaySideEdge[] {
  const play = timelineStructure(timeline).gameplay;
  // A video of two plays is made without cards: what fades there is the user's.
  if (play === null || timeline.others !== undefined) return [];
  const rate = timeline.clockRate;
  const ids = structureTracks(timeline);
  const edges: PlaySideEdge[] = [];
  for (const track of timeline.video) {
    if (track.id === ids.background || track.id === ids.cards) continue;
    for (const clip of track.clips) {
      if (!showsPlay(clip)) continue;
      const sides: ('start' | 'end')[] = [];
      if (Math.abs(clip.start - play.start) <= TIME_EPSILON) sides.push('start');
      if (Math.abs(clipEnd(clip, rate) - play.playEnd) <= TIME_EPSILON) sides.push('end');
      for (const side of sides) {
        if (!isCut(track, clip, side, rate)) edges.push({ track, clip, side });
      }
    }
  }
  return edges;
}

/**
 * The places (`<clip id>:start`, `<clip id>:end`) the play's fades are written on: what the rules
 * own, which a layout preset therefore does not keep.
 */
export function playSideSlots(timeline: Readonly<EditTimeline>): Set<string> {
  return new Set(playSideEdges(timeline).map(({ clip, side }) => `${clip.id}:${side}`));
}

/**
 * Gives the edges of `playSideEdges` on the tracks `only` names (every track without it) the
 * transitions the cards' transitions ask for, in place; what stood on such an edge is replaced.
 */
function setPictureFades(
  timeline: EditTimeline,
  transitions: Readonly<PlaySideRules>,
  play: { playEnd: number; end: number },
  only?: ReadonlySet<string>,
): TransitionSpec | null {
  const specs = playSideSpecs(timeline, transitions, play);
  const { edge } = transitionWriter(timeline);
  for (const { track, clip, side } of playSideEdges(timeline)) {
    if (only !== undefined && !only.has(track.id)) continue;
    edge(
      { track, clip },
      side,
      side === 'start' ? specs.start : specs.end,
      `${clip.id}-${side === 'start' ? 'in' : 'out'}`,
    );
  }
  return specs.start;
}

/**
 * Gives the play's picture and sound the fades the cards' transitions ask for, in place: each
 * edge of `playSideEdges` gets a transition, and the sound of the play that starts with it fades
 * in over the same length. For a time line being laid out.
 */
export function setPlaySide(timeline: EditTimeline, transitions: Readonly<PlaySideRules>): void {
  const play = timelineStructure(timeline).gameplay;
  if (play === null) return;
  const start = setPictureFades(timeline, transitions, play);
  const rate = timeline.clockRate;
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind !== 'gameplayAudio' || clip.part !== 'play') continue;
      if (Math.abs(clip.start - play.start) > TIME_EPSILON) continue;
      clip.fadeInMs = start?.durationMs ?? 0;
      fitFades(clip, (clip.outPoint - clip.inPoint) / rate);
    }
  }
}

/** No transition anywhere: what a time line without a card to read from is read against. */
const NO_TRANSITIONS = Object.freeze({
  transitions: Object.freeze({
    intro: Object.freeze({ in: null, out: null }),
    results: Object.freeze({ in: null, out: null }),
  }),
  failure: Object.freeze({ out: null }),
});

/**
 * `timeline` with the play's picture fading on the video tracks `tracks` names (the tracks a
 * layout preset just added to it), from the transitions its cards have now. Every other track,
 * the transitions the user has on them and the fade of the play's sound stay as they are;
 * `timeline` itself is not changed.
 */
export function withPlaySideOnTracks(
  timeline: Readonly<EditTimeline>,
  tracks: ReadonlySet<string>,
): EditTimeline {
  const play = timelineStructure(timeline).gameplay;
  if (play === null || tracks.size === 0) return timeline as EditTimeline;
  const result = copyData(timeline) as EditTimeline;
  setPictureFades(result, ruleTransitionsOf(result, NO_TRANSITIONS), play, tracks);
  return result;
}
