/**
 * The model of a video the studio had before the edit time line, kept for the tests that make a
 * time line from a few plain choices: the kept parts of a play with a transition between each two,
 * the intro and outro cards and the failure screen (`ProgramSettings`), and the edit time line
 * those come to for a play (`programTimeline`). The cards, the failure effect, the music and the
 * HUD across cuts become the rules of a new time line (`buildEditTimeline`); each part kept is
 * cut out of the whole play with the edits the editor itself makes, so the sound, the elements
 * and the links follow it. `ProgramClip` is the shape of the main track the tests look for what
 * is where in (`programClipsOf` in `edit-timeline.ts`).
 */
import { MIN_SEGMENT_MS } from '../packages/core/src/edit/play-facts.ts';
import type { FailureStyle, HudContinuity } from '../packages/core/src/edit/play-facts.ts';
import { DEFAULT_TIMELINE_RULES } from '../packages/core/src/edit/rules.ts';
import type { TimelineRules } from '../packages/core/src/edit/rules.ts';
import { buildEditTimeline } from '../packages/core/src/edit/build-timeline.ts';
import { applyEdit } from '../packages/core/src/edit/ops/apply-edit.ts';
import type { TimelineEdit } from '../packages/core/src/edit/ops/timeline-edit.ts';
import { playEnd } from '../packages/core/src/edit/play-facts.ts';
import type {
  EditTimeline,
  GameplayClip,
  Transition,
} from '../packages/core/src/edit/edit-timeline.ts';
import type { PlayFacts } from '../packages/core/src/edit/play-facts.ts';
import type { SceneKind } from '../packages/core/src/scene-kinds.ts';
import type { VideoLayout } from '../packages/core/src/layout/layout.ts';

export type FastForwardSpeed = 8 | 16 | 32;
export type TransitionKind = 'cut' | 'fade' | 'crossfade' | 'fastForward' | 'card';

/** A transition with every kind's length kept. */
export interface LegacyTransition {
  kind: TransitionKind;
  fadeMs: number;
  crossfadeMs: number;
  speed: FastForwardSpeed;
  cardMs: number;
}

export const DEFAULT_TRANSITION: Readonly<LegacyTransition> = Object.freeze({
  kind: 'cut',
  fadeMs: 600,
  crossfadeMs: 800,
  speed: 16,
  cardMs: 1500,
});

/** A kept part of the play, in beatmap time, and the transition into the next. */
export interface Segment {
  start: number;
  end: number;
  transition: LegacyTransition;
}

export interface SceneSlot {
  enabled: boolean;
  durationMs: number;
}

export interface ProgramSettings {
  segments: Segment[];
  hudContinuity: HudContinuity;
  intro: { playerCard: SceneSlot; beatmapCard: SceneSlot; music: 'preview' | 'none' };
  outro: { results: SceneSlot; music: 'continue' | 'none' };
  failure: {
    style: FailureStyle;
    effectMs: number;
    showCard: boolean;
    cardMs: number;
    continueToOutro: boolean;
  };
}

export const DEFAULT_PROGRAM_SETTINGS: Readonly<ProgramSettings> = Object.freeze({
  segments: [] as Segment[],
  hudContinuity: 'continue',
  intro: Object.freeze({
    playerCard: Object.freeze({ enabled: true, durationMs: 5000 }),
    beatmapCard: Object.freeze({ enabled: true, durationMs: 5000 }),
    music: 'preview',
  }),
  outro: Object.freeze({
    results: Object.freeze({ enabled: true, durationMs: 9000 }),
    music: 'continue',
  }),
  failure: Object.freeze({
    style: 'freeze',
    effectMs: 1500,
    showCard: true,
    cardMs: 4500,
    continueToOutro: false,
  }),
});

/** A clip of the main track as the former program listed it. */
export type ProgramClip =
  | { kind: 'scene'; scene: SceneKind; start: number; duration: number }
  | { kind: 'gameplay'; start: number; duration: number; from: number; to: number; segment: number }
  | {
      kind: 'transition';
      transition: TransitionKind;
      start: number;
      duration: number;
      from: number;
      to: number;
      settings: LegacyTransition;
    }
  | { kind: 'failEffect'; style: FailureStyle; start: number; duration: number; at: number };

/** What the edit time line is made from. */
interface BridgeInput {
  layout: Readonly<VideoLayout>;
  facts: Readonly<PlayFacts>;
  /** The frame length, ms (edits keep times on its grid). */
  frameMs: number;
}

/** The studio's transition as the edit time line has it. */
function transitionOf(studio: Readonly<LegacyTransition>): Transition {
  switch (studio.kind) {
    case 'fade':
      return { kind: 'fade', durationMs: studio.fadeMs, align: 'center', fadeGameplaySound: false };
    case 'crossfade':
      return {
        kind: 'crossfade',
        durationMs: studio.crossfadeMs,
        align: 'center',
        fadeGameplaySound: false,
      };
    case 'fastForward':
      return { kind: 'fastForward', speed: studio.speed };
    case 'card':
      return { kind: 'timeJump', durationMs: studio.cardMs };
    case 'cut':
      return { kind: 'cut' };
  }
}

/** The rules of a new time line the studio's choices come to. */
function rulesOf(program: Readonly<ProgramSettings>): TimelineRules {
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
    // The tests compare cards and plays picture for picture, with no card transition between.
    cardTransition: { kind: 'cut' },
    mix: DEFAULT_TIMELINE_RULES.mix,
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

/** The edit time line of `program` for a play with `input.facts` (see the module's notes). */
function bridgeTimeline(program: Readonly<ProgramSettings>, input: BridgeInput): EditTimeline {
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

/** The edit time line of `program` for a play with `input.facts`. */
export function programTimeline(
  program: Readonly<ProgramSettings>,
  input: BridgeInput,
): EditTimeline {
  return bridgeTimeline(program, input);
}
