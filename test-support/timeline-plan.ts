/**
 * A time line made for the tests from a few plain choices: the rules of a new time line (the
 * cards, the failure effect and the music, `TimelineRules`) and the kept parts of a play. The
 * rules build the time line (`buildEditTimeline`); each part kept is cut out of the whole play
 * with the edits the editor itself makes, so the sound, the elements and the links follow it.
 */
import { builtinSceneChoices } from '../packages/core/src/style-packs/scene-styles.ts';
import { DEFAULT_PLAYFIELD_SEED } from '../packages/core/src/edit/playfield-look.ts';
import type { PlayfieldSeed } from '../packages/core/src/edit/playfield-look.ts';
import { CLASSIC_THEME } from '../packages/core/src/theme/theme.ts';
import { MIN_SEGMENT_MS } from '../packages/core/src/edit/play-facts.ts';
import type { TimelineRules } from '../packages/core/src/edit/rules.ts';
import { BUILTIN_STYLES } from '../packages/core/src/style-packs/builtin-styles.ts';
import { buildEditTimeline } from '../packages/core/src/edit/build-timeline.ts';
import { applyEdit } from '../packages/core/src/edit/ops/apply-edit.ts';
import type { TimelineEdit } from '../packages/core/src/edit/ops/timeline-edit.ts';
import { playEnd } from '../packages/core/src/edit/play-facts.ts';
import type { EditTimeline, PlayfieldClip } from '../packages/core/src/edit/edit-timeline.ts';
import { onePlay } from '../packages/core/src/edit/plays.ts';
import type { PlayFacts } from '../packages/core/src/edit/play-facts.ts';
import { defaultPresetTracks } from '../packages/core/src/layout-presets/builtin-layout-presets.ts';
import type { LayoutPresetTracks } from '../packages/core/src/edit/preset-tracks.ts';
import { LONG_INTRO_RULES } from './long-intro-rules.ts';

/** A kept part of the play, in beatmap time. */
export interface KeptPart {
  start: number;
  end: number;
}

/** The rules of a new time line and the parts of the play it keeps (none: the whole play). */
export interface TimelinePlan extends TimelineRules {
  keep: KeptPart[];
}

/**
 * The plan the tests start from: `LONG_INTRO_RULES`, except that the intro plays the song's
 * preview under the cards and a failed play ends in the freeze effect; the whole play is kept.
 */
export const TEST_PLAN: Readonly<TimelinePlan> = Object.freeze({
  ...LONG_INTRO_RULES,
  intro: Object.freeze({ ...LONG_INTRO_RULES.intro, music: 'preview' as const }),
  failure: Object.freeze({ ...LONG_INTRO_RULES.failure, style: 'freeze' as const }),
  keep: [] as KeptPart[],
});

/** What the time line of a plan is made from. */
export interface BridgeInput {
  /** The tracks the time line starts from (the default look's when absent). */
  tracks?: Readonly<LayoutPresetTracks>;
  facts: Readonly<PlayFacts>;
  /** The frame length, ms (edits keep times on its grid). */
  frameMs: number;
  /** What the playfield and game sound clips start with (the default skin's when absent). */
  seed?: Readonly<PlayfieldSeed>;
}

/** The playfield track's playfield clips, in order. */
function gameplayOf(timeline: Readonly<EditTimeline>): PlayfieldClip[] {
  const track = timeline.video.find((entry) => entry.id === 'playfield');
  return (track?.clips ?? []).filter((clip): clip is PlayfieldClip => clip.kind === 'playfield');
}

/** Applies `edit` to `timeline`, which must accept it. */
function apply(timeline: EditTimeline, input: BridgeInput, edit: TimelineEdit): EditTimeline {
  const result = applyEdit(timeline, edit, {
    styles: BUILTIN_STYLES,
    boxOnStyleChange: () => 'keep' as const,
    keepsAspect: () => false,
    facts: onePlay(input.facts),
    frameMs: input.frameMs,
    mediaLengths: new Map(),
    resolvedRects: new Map(),
    fallbackTheme: CLASSIC_THEME,
    fallbackSkin: DEFAULT_PLAYFIELD_SEED,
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
        clip.kind === 'playfield' || (clip.kind === 'gameplayAudio' && clip.part === 'play')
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

/**
 * `timeline` with the video time `[from, to)` cut out of every track, as a user cuts a play in a
 * video editor that has no cut-all-tracks edit yet: every clip across an end of the stretch is
 * split there, what lies inside goes, and what comes after on every track moves back by the
 * stretch. All with the editor's own edits.
 */
export function cutEveryTrack(
  timeline: EditTimeline,
  input: BridgeInput,
  from: number,
  to: number,
): EditTimeline {
  return cutOut(timeline, input, from, to);
}

/** The edit time line of `plan` for a play with `input.facts` (see the module's notes). */
export function timelineOfPlan(plan: Readonly<TimelinePlan>, input: BridgeInput): EditTimeline {
  const { keep, ...rules } = plan;
  const { facts, frameMs } = input;
  let timeline = buildEditTimeline({
    cards: builtinSceneChoices(),
    rules,
    tracks: input.tracks ?? defaultPresetTracks(CLASSIC_THEME),
    facts,
    ...(input.seed === undefined ? {} : { seed: input.seed }),
  });
  const rate = facts.play.clockRate;
  const whole = gameplayOf(timeline)[0];
  if (whole === undefined) return timeline;
  const first = whole.inPoint;
  const last = whole.outPoint;
  // The kept parts within the play, in beatmap time.
  const kept = keep
    .map((part) => ({
      start: Math.max(first, part.start),
      end: Math.min(last, part.end, playEnd(facts.play)),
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

  return timeline;
}
