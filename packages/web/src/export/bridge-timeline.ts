/**
 * A stand-in until the studio edits the edit time line itself: the edit time line of the studio's
 * time line of cards, kept parts and transitions (`Timeline`), for a play with `facts`. The cards,
 * the failure effect, the music and the HUD across cuts become the rules of a new time line
 * (`buildEditTimeline`); each part the studio kept is cut out of the whole play with the
 * edits the editor itself makes (split, ripple delete, set transition), so the sound, the
 * elements and the links follow it. Elements show as the layout says they do in the scenes (the
 * studio's element spans are not carried over), and a play that fails keeps its failure effect
 * whichever parts are kept.
 */

import { DEFAULT_TIMELINE_RULES, applyEdit, buildEditTimeline } from '@ord/core/edit';
import type {
  EditTimeline,
  GameplayClip,
  PlayFacts,
  TimelineEdit,
  TimelineRules,
  Transition,
} from '@ord/core/edit';
import { MIN_SEGMENT_MS, programFromTimeline } from '@ord/core';
import type {
  ProgramSettings,
  Timeline,
  Transition as StudioTransition,
  VideoLayout,
} from '@ord/core';
import { playEnd } from '@ord/core/edit';

/** What the stand-in is made from. */
export interface BridgeInput {
  /** The studio's time line. */
  timeline: Readonly<Timeline>;
  layout: Readonly<VideoLayout>;
  facts: Readonly<PlayFacts>;
  /** The project's frame length, ms (edits keep times on its grid). */
  frameMs: number;
}

/** The studio's transition as the edit time line has it. */
function transitionOf(studio: Readonly<StudioTransition>): Transition {
  switch (studio.kind) {
    case 'fade':
      return { kind: 'fade', durationMs: studio.fadeMs };
    case 'crossfade':
      return { kind: 'crossfade', durationMs: studio.crossfadeMs };
    case 'fastForward':
      return { kind: 'fastForward', speed: studio.speed };
    case 'card':
      return { kind: 'timeJump', durationMs: studio.cardMs };
    case 'cut':
      return { kind: 'cut' };
  }
}

/** The rules of a new time line the studio's choices come to. */
export function rulesOf(program: Readonly<ProgramSettings>): TimelineRules {
  const { intro, outro, failure } = program;
  return {
    intro: {
      playerCard: { enabled: intro.playerCard.enabled, duration: intro.playerCard.durationMs },
      beatmapCard: { enabled: intro.beatmapCard.enabled, duration: intro.beatmapCard.durationMs },
      music: intro.music,
    },
    outro: {
      results: { enabled: outro.results.enabled, duration: outro.results.durationMs },
      music: outro.music,
    },
    failure: {
      style: failure.style,
      effectMs: failure.effectMs,
      card: { enabled: failure.showCard, duration: failure.cardMs },
      continueToOutro: failure.continueToOutro,
    },
    hudContinuity: program.hudContinuity,
    transition: DEFAULT_TIMELINE_RULES.transition,
  };
}

/** The main track's gameplay clips, in order. */
function gameplayOf(timeline: Readonly<EditTimeline>): GameplayClip[] {
  const main = timeline.video.find((track) => track.id === 'main');
  return (main?.clips ?? []).filter((clip): clip is GameplayClip => clip.kind === 'gameplay');
}

/** Applies `edit` to `timeline`, which must accept it. */
function apply(timeline: EditTimeline, input: BridgeInput, edit: TimelineEdit): EditTimeline {
  const result = applyEdit(timeline, input.layout, edit, {
    facts: input.facts,
    frameMs: input.frameMs,
    mediaLengths: new Map(),
    resolvedRects: new Map(),
  });
  if (!result.ok) throw new RangeError(`The time line could not be cut: ${result.reason}`);
  return result.timeline;
}

/** A clip of any track with where it lies in the video. */
interface Span {
  id: string;
  start: number;
  end: number;
}

/** Every clip of every track, with its span. */
function spansOf(timeline: Readonly<EditTimeline>): Span[] {
  const spans: Span[] = [];
  const rate = timeline.clockRate;
  for (const track of [...timeline.video, ...timeline.audio]) {
    for (const clip of track.clips as readonly (typeof track.clips)[number][]) {
      const length =
        clip.kind === 'gameplay' || (clip.kind === 'gameplayAudio' && clip.part === 'play')
          ? (clip.outPoint - clip.inPoint) / rate
          : clip.duration;
      spans.push({ id: clip.id, start: clip.start, end: clip.start + length });
    }
  }
  return spans;
}

const EPSILON = 1e-6;

/**
 * Cuts video time `[from, to)` out of the whole time line, as the editor does: the clips across
 * `from` are split there, those that start in the gap lose their start (or go, when they end in
 * it), and everything after the gap moves back by its length. A gap at the start of the play has
 * nothing before it to split from, and one at its end nothing after it.
 */
function cutOut(
  timeline: EditTimeline,
  input: BridgeInput,
  from: number,
  to: number,
): EditTimeline {
  let result = timeline;
  const gap = to - from;
  const across = spansOf(result).filter(
    (span) => span.start < from - EPSILON && span.end > from + EPSILON,
  );
  // Split what lies across the start of the gap (if only a gap's worth is left of it, trim it).
  const split = across.filter((span) => span.end > to + EPSILON).map((span) => span.id);
  const ends = across.filter((span) => span.end <= to + EPSILON).map((span) => span.id);
  if (split.length > 0) {
    result = apply(result, input, { op: 'split', clips: split, at: from, alone: true });
  }
  for (const id of ends) {
    result = apply(result, input, {
      op: 'trim',
      clips: [id],
      edge: 'end',
      to: from,
      push: false,
      alone: true,
    });
  }
  // What starts in the gap loses its start, or goes.
  for (const span of spansOf(result)) {
    if (span.start < from - EPSILON || span.start >= to - EPSILON) continue;
    result =
      span.end <= to + EPSILON
        ? apply(result, input, { op: 'delete', clips: [span.id], alone: true })
        : apply(result, input, {
            op: 'trim',
            clips: [span.id],
            edge: 'start',
            to,
            push: false,
            alone: true,
          });
  }
  const later = spansOf(result)
    .filter((span) => span.start >= to - EPSILON)
    .map((span) => span.id);
  if (later.length > 0) {
    result = apply(result, input, { op: 'move', clips: later, delta: -gap, alone: true });
  }
  return result;
}

/** The edit time line of `input` (see the module's notes). */
export function bridgeTimeline(input: BridgeInput): EditTimeline {
  const program = programFromTimeline(input.timeline);
  const { facts, frameMs } = input;
  let timeline = buildEditTimeline({
    rules: rulesOf(program),
    layout: input.layout,
    tracks: null,
    facts,
  });
  const rate = facts.play.clockRate;
  const whole = gameplayOf(timeline)[0];
  if (whole === undefined) return timeline;
  const first = whole.inPoint;
  const last = whole.outPoint;
  // The kept parts within the play, in beatmap time.
  const kept = program.segments
    .map((segment) => ({
      start: Math.max(first, segment.start),
      end: Math.min(last, segment.end, playEnd(facts.play)),
      transition: segment.transition,
    }))
    .filter((part) => part.end - part.start >= MIN_SEGMENT_MS)
    // Cuts snap to frames: a part of the shortest length could come out a rounding under it, so
    // a part that short gets a frame more.
    .map((part) =>
      part.end - part.start < MIN_SEGMENT_MS + frameMs * rate
        ? { ...part, end: Math.min(last, part.start + MIN_SEGMENT_MS + frameMs * rate) }
        : part,
    );
  if (kept.length === 0) return timeline;

  const snap = (ms: number): number => Math.round(ms / frameMs) * frameMs;
  // The ends of the play are where the clip is, whatever the grid says (a cut there leaves
  // nothing of the clip on the far side).
  const toVideo = (time: number): number =>
    time <= first
      ? whole.start
      : time >= last
        ? whole.start + (last - first) / rate
        : snap(whole.start + (time - first) / rate);
  // What is cut out: before the first part, between two, and after the last, last first so
  // that the times of the earlier ones stay where they are.
  const gaps: { from: number; to: number }[] = [];
  if (kept[0]!.start > first) gaps.push({ from: first, to: kept[0]!.start });
  for (let i = 1; i < kept.length; i++) {
    if (kept[i]!.start > kept[i - 1]!.end)
      gaps.push({ from: kept[i - 1]!.end, to: kept[i]!.start });
  }
  if (kept[kept.length - 1]!.end < last) gaps.push({ from: kept[kept.length - 1]!.end, to: last });
  for (const gap of gaps.reverse()) {
    const from = toVideo(gap.from);
    const to = toVideo(gap.to);
    if (to > from) timeline = cutOut(timeline, input, from, to);
  }

  // The transitions of the joins that remain, in the order of the parts.
  for (let i = 1; i < kept.length; i++) {
    const transition = transitionOf(program.segments[i - 1]?.transition ?? kept[i - 1]!.transition);
    if (transition.kind === 'cut') continue;
    const clips = gameplayOf(timeline);
    const right = clips[i];
    if (right === undefined || right.transitionIn === null) continue;
    timeline = apply(timeline, input, { op: 'setTransition', clip: right.id, transition });
  }
  return timeline;
}
