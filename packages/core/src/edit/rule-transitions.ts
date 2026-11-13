/**
 * The transitions the time line rules give: on the ends of the intro cards and the results card,
 * on the background where it changes with them, and at the end of the failure effect. A new time
 * line has them (`buildEditTimeline`), applying rules puts them back, and a layout preset keeps
 * the ones a time line has (`ruleTransitionsOf`).
 */

import { clipEnd, TIME_EPSILON } from './clips.ts';
import type { EditTimeline, VideoClip, VideoTrack } from './edit-timeline.ts';
import { takenIds, uniqueId } from './ids.ts';
import { timelineStructure } from './preset-tracks.ts';
import type { CardEdgeRules, TimelineRules, TransitionSpec } from './rules.ts';
import { settleTrackTransitions, slotsOf, touchesNext } from './settle-transitions.ts';
import { structureTracks } from './structure-tracks.ts';

/** The transitions of a time line's rules (the part of `TimelineRules` they are in). */
export interface RuleTransitions {
  intro: CardEdgeRules;
  results: CardEdgeRules;
  /** The end of the failure effect. */
  failureOut: TransitionSpec | null;
}

/** A clip and its track, to say where a rule's transition goes. */
interface Found {
  track: VideoTrack;
  clip: VideoClip;
}

/**
 * The card clips of `scenes`, over every track, in order of start. A card the rules switched off
 * is one of them: it keeps its place (and its time stays blank), so its transitions stay as well.
 */
function cardsOf(timeline: Readonly<EditTimeline>, scenes: readonly string[]): Found[] {
  const found: Found[] = [];
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'scene' && scenes.includes(clip.scene)) {
        found.push({ track, clip });
      }
    }
  }
  return found.sort((a, b) => a.clip.start - b.clip.start);
}

/** Whether `clip`'s start (or end) is up against another clip of its track (it is a cut, not an edge). */
function isCut(
  track: Readonly<VideoTrack>,
  clip: Readonly<VideoClip>,
  side: 'start' | 'end',
  rate: number,
) {
  const index = track.clips.indexOf(clip);
  return side === 'start'
    ? index > 0 && touchesNext(track.clips, index - 1, rate)
    : touchesNext(track.clips, index, rate);
}

/** The transition on `side` of `clip`, as a spec: on the edge itself or on the cut there. */
function specAt(
  track: Readonly<VideoTrack>,
  clip: Readonly<VideoClip>,
  side: 'start' | 'end',
): TransitionSpec | null {
  const slot = `${clip.id}:${side}`;
  const found = track.transitions.find((transition) => slotsOf(transition.at).includes(slot));
  return found === undefined ? null : { kind: found.kind, durationMs: found.durationMs };
}

/**
 * The transitions `timeline` has where the rules put them; where it has no card (or failure
 * effect) to read from, `base`'s.
 */
export function ruleTransitionsOf(
  timeline: Readonly<EditTimeline>,
  base: Readonly<Pick<TimelineRules, 'transitions' | 'failure'>>,
): RuleTransitions {
  const result: RuleTransitions = {
    intro: { ...base.transitions.intro },
    results: { ...base.transitions.results },
    failureOut: base.failure.out === null ? null : { ...base.failure.out },
  };
  const intro = cardsOf(timeline, ['playerCard', 'beatmapCard']);
  if (intro.length > 0) {
    const first = intro[0]!;
    const last = intro.reduce((a, b) =>
      clipEnd(b.clip, timeline.clockRate) > clipEnd(a.clip, timeline.clockRate) ? b : a,
    );
    result.intro = {
      in: specAt(first.track, first.clip, 'start'),
      out: specAt(last.track, last.clip, 'end'),
    };
  }
  const results = cardsOf(timeline, ['results'])[0];
  if (results !== undefined) {
    result.results = {
      in: specAt(results.track, results.clip, 'start'),
      out: specAt(results.track, results.clip, 'end'),
    };
  }
  for (const track of timeline.video) {
    const fail = track.clips.find((clip) => clip.kind === 'fail');
    if (fail !== undefined) result.failureOut = specAt(track, fail, 'end');
  }
  return result;
}

/**
 * Puts the rules' transitions on `timeline`, in place: each place is cleared first, then given the
 * rule's transition (none for null). A card edge that is up against another clip is a cut and is
 * left alone. The background clip joins at the start of the play and at the end of the play (or
 * its failure effect) change with the cards: the first has the intro's out, aligned to end at the cut,
 * the second the results' in, aligned to start at the cut.
 */
export function setRuleTransitions(timeline: EditTimeline, rules: Readonly<RuleTransitions>): void {
  const rate = timeline.clockRate;
  const taken = takenIds(timeline);
  const put = (
    track: VideoTrack,
    at: VideoTrack['transitions'][number]['at'],
    spec: TransitionSpec | null,
    name: string,
  ): void => {
    const slots = slotsOf(at);
    const cleared = track.transitions.filter((transition) =>
      slotsOf(transition.at).some((slot) => slots.includes(slot)),
    );
    track.transitions = track.transitions.filter((transition) => !cleared.includes(transition));
    // The ids of what was there are free again, so that putting the same back gives the same ids.
    for (const transition of cleared) taken.delete(transition.id);
    if (spec === null) return;
    track.transitions.push({
      id: uniqueId(taken, `transition-${name}`),
      kind: spec.kind,
      durationMs: spec.durationMs,
      at,
    });
    settleTrackTransitions(track, rate);
  };
  const edge = (
    found: Found,
    side: 'start' | 'end',
    spec: TransitionSpec | null,
    name: string,
  ): void => {
    if (isCut(found.track, found.clip, side, rate)) return;
    put(found.track, { edge: side, clip: found.clip.id }, spec, name);
  };

  const intro = cardsOf(timeline, ['playerCard', 'beatmapCard']);
  if (intro.length > 0) {
    const first = intro[0]!;
    const last = intro.reduce((a, b) => (clipEnd(b.clip, rate) > clipEnd(a.clip, rate) ? b : a));
    edge(first, 'start', rules.intro.in, 'intro-in');
    edge(last, 'end', rules.intro.out, 'intro-out');
  }
  const results = cardsOf(timeline, ['results'])[0];
  if (results !== undefined) {
    edge(results, 'start', rules.results.in, 'results-in');
    edge(results, 'end', rules.results.out, 'results-out');
  }
  for (const track of timeline.video) {
    const fail = track.clips.find((clip) => clip.kind === 'fail');
    if (fail !== undefined) edge({ track, clip: fail }, 'end', rules.failureOut, 'failure-out');
  }

  // The background changes with the cards: its joins at the start and the end of the play.
  const ids = structureTracks(timeline);
  const background = timeline.video.find((track) => track.id === ids.background);
  const play = timelineStructure(timeline).gameplay;
  if (background === undefined || play === null) return;
  const joinAt = (time: number): [VideoClip, VideoClip] | null => {
    const clips = background.clips;
    const index = clips.findIndex((clip) => Math.abs(clip.start - time) <= TIME_EPSILON);
    if (index <= 0 || !touchesNext(clips, index - 1, rate)) return null;
    return [clips[index - 1]!, clips[index]!];
  };
  const start = joinAt(play.start);
  if (start !== null && intro.length > 0) {
    put(
      background,
      { edge: 'join', left: start[0].id, right: start[1].id, align: 'end' },
      rules.intro.out,
      'background-intro',
    );
  }
  const end = joinAt(play.end);
  if (end !== null && results !== undefined) {
    put(
      background,
      { edge: 'join', left: end[0].id, right: end[1].id, align: 'start' },
      rules.results.in,
      'background-results',
    );
  }
}
