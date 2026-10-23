/**
 * The program of a video: which parts of the play it shows and what comes between them. The
 * user's choices (`ProgramSettings`: segments, transitions, intro, outro, the failure screen)
 * and the play's own extent (`PlayExtent`) become a time line of clips in video time
 * (`ProgramTimeline`, see {@link buildProgram}); every video frame and every audio sample of
 * the export is looked up on it (see {@link programFrameAt} and the offline mix), and the
 * player's "preview the whole video" plays the same time line.
 *
 * Two clocks: **beatmap time** (ms of the `.osu` file, as the engine counts) and **video time**
 * (ms from the first frame of the video). Gameplay advances `clockRate` beatmap ms per video ms
 * (1.5 with DT): the play's real speed, never the player's preview speed.
 */

import { gameplayTime } from './frame-clock.ts';

/** The transitions between two kept segments (the segments demo). */
export const TRANSITION_KINDS = ['cut', 'fade', 'crossfade', 'fastForward', 'card'] as const;
/**
 * - `cut`: straight to the next segment.
 * - `fade`: the first fades to black over half of `fadeMs`, the next fades in over the rest.
 * - `crossfade`: the end of the first blends into the start of the next over `crossfadeMs`.
 * - `fastForward`: the skipped part plays sped up (`speed` times the play's rate, with a
 *   motion-blur look), lasting `max(400, gap / speed)` ms of video, where `gap` is the skipped
 *   beatmap time divided by the clock rate; a gap shorter than 1,000 ms of video is a cut.
 * - `card`: a card ("skipped 0:42 → 1:10") over the dimmed first frame of the next segment, for
 *   `cardMs`.
 */
export type TransitionKind = (typeof TRANSITION_KINDS)[number];

export const FAST_FORWARD_SPEEDS = [8, 16, 32] as const;
export type FastForwardSpeed = (typeof FAST_FORWARD_SPEEDS)[number];

/**
 * A transition. Every kind's length is kept, so that switching kinds back and forth keeps what
 * the user set; only the current kind's applies.
 */
export interface Transition {
  kind: TransitionKind;
  /** 200–3,000 ms. */
  fadeMs: number;
  /** 200–3,000 ms; at most the shorter of the two segments it joins. */
  crossfadeMs: number;
  speed: FastForwardSpeed;
  /** 500–5,000 ms. */
  cardMs: number;
}

export const DEFAULT_TRANSITION: Readonly<Transition> = Object.freeze({
  kind: 'cut',
  fadeMs: 600,
  crossfadeMs: 800,
  speed: 16,
  cardMs: 1500,
});

export const TRANSITION_LIMITS = Object.freeze({
  fadeMs: { min: 200, max: 3000 },
  crossfadeMs: { min: 200, max: 3000 },
  cardMs: { min: 500, max: 5000 },
});

/** A gap shorter than this (video ms) is cut instead of fast-forwarded. */
export const MIN_FAST_FORWARD_GAP_MS = 1000;
/** The shortest fast-forward, video ms. */
export const MIN_FAST_FORWARD_MS = 400;

/** The shortest segment, beatmap ms. */
export const MIN_SEGMENT_MS = 500;

/**
 * A kept part of the play, in beatmap time (`start < end`), and the transition into the next
 * segment (ignored on the last). Segments are in time order and do not overlap; they may touch.
 */
export interface Segment {
  start: number;
  end: number;
  transition: Transition;
}

/**
 * What the HUD does across a transition: `continue` keeps it and its numbers run to their new
 * values (450 ms after a cut, over the transition otherwise); `hide` fades it out for the
 * transition and back in (300 ms) after.
 */
export const HUD_CONTINUITY = ['continue', 'hide'] as const;
export type HudContinuity = (typeof HUD_CONTINUITY)[number];

/** An intro or outro scene: on or off, and how long it shows. */
export interface SceneSlot {
  enabled: boolean;
  /** 2,000–10,000 ms. */
  durationMs: number;
}

export const SCENE_DURATION_LIMITS = Object.freeze({ min: 2000, max: 10000 });

export interface IntroSettings {
  playerCard: SceneSlot;
  beatmapCard: SceneSlot;
  /**
   * What the intro plays: `preview`, the song from the beatmap's preview point (40 % into the
   * song when it has none), fading in; `none`, silence.
   */
  music: 'preview' | 'none';
}

export interface OutroSettings {
  results: SceneSlot;
  /** `continue`: the song plays on from where the last segment ended (silence once it ends). */
  music: 'continue' | 'none';
}

/**
 * The failure screen of a failed play (decision of the failed-replay demo): `classic`, as the
 * game: it slows down, the playfield sinks and fades with a red tint, the music winds down; or
 * `freeze`: the frame freezes and loses its colour, a FAILED stamp lands, the music fades out.
 */
export const FAILURE_STYLES = ['classic', 'freeze'] as const;
export type FailureStyle = (typeof FAILURE_STYLES)[number];

export interface FailureSettings {
  style: FailureStyle;
  /** Length of the effect after the fail, 500–3,000 ms. */
  effectMs: number;
  /** Whether the failure card (FAILED, or the partial result) follows the effect. */
  showCard: boolean;
  /** 2,000–10,000 ms. */
  cardMs: number;
  /**
   * Whether the outro follows. Off by default: a failed play ends with its card. On, the results
   * scene shows the failed play (grade F, how far it got).
   */
  continueToOutro: boolean;
}

export const FAILURE_LIMITS = Object.freeze({
  effectMs: { min: 500, max: 3000 },
  cardMs: SCENE_DURATION_LIMITS,
});

/** The user's choices for the program. */
export interface ProgramSettings {
  /** The kept parts, in time order; empty keeps the whole play. */
  segments: Segment[];
  hudContinuity: HudContinuity;
  intro: IntroSettings;
  outro: OutroSettings;
  /** Applies only to a play that fails. */
  failure: FailureSettings;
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

// ---------------------------------------------------------------------------
// The time line
// ---------------------------------------------------------------------------

/**
 * Gameplay after the end of the last object that the whole play keeps, beatmap ms at rate 1
 * (scaled by the clock rate), so that the last judgements and the music's next bars are seen.
 */
export const PLAY_TAIL_MS = 2000;

/** The facts of the play the program is built on. */
export interface PlayExtent {
  /** Where the whole play starts, beatmap ms: the player's start (`introStart`). */
  start: number;
  /**
   * Where the whole play ends, beatmap ms: the end of the last object plus
   * `PLAY_TAIL_MS × clockRate`; for a failed play, the fail.
   */
  end: number;
  /** When the play failed, beatmap ms; null when it did not. */
  failTime: number | null;
  /** Beatmap ms per video ms (DT 1.5, HT 0.75, and custom speeds). */
  clockRate: number;
}

/** The scenes of a video. `failCard` is the card after a failure effect. */
export const SCENE_KINDS = ['playerCard', 'beatmapCard', 'results', 'failCard'] as const;
export type SceneKind = (typeof SCENE_KINDS)[number];

/**
 * One clip of the time line; `start` and `duration` are video ms, clips follow each other
 * without gaps or overlaps (each starts where the previous ends).
 *
 * - `scene`: an intro or outro card, or the failure card.
 * - `gameplay`: the play from beatmap time `from` to `to`, at the clock rate
 *   (`duration = (to - from) / clockRate`).
 * - `transition`: between a segment ending at beatmap time `from` and the next starting at `to`
 *   (`kind` is what plays: a fast-forward over a too-short gap is listed as a `cut`, whose
 *   duration is 0, and is kept so that the audio knows to fade).
 * - `failEffect`: the failure effect, starting at the fail (`at`, beatmap ms).
 */
export type ProgramClip =
  | { kind: 'scene'; scene: SceneKind; start: number; duration: number }
  | {
      kind: 'gameplay';
      start: number;
      duration: number;
      from: number;
      to: number;
      /** Index of the segment in `ProgramSettings.segments` (0 when the whole play is kept). */
      segment: number;
    }
  | {
      kind: 'transition';
      transition: TransitionKind;
      start: number;
      duration: number;
      from: number;
      to: number;
      /** The transition's settings (speed, lengths), as the segment before it has them. */
      settings: Transition;
    }
  | { kind: 'failEffect'; style: FailureStyle; start: number; duration: number; at: number };

export interface ProgramTimeline {
  clips: ProgramClip[];
  /** End of the last clip, video ms. */
  durationMs: number;
  /** The extent it was built for. */
  play: PlayExtent;
  hudContinuity: HudContinuity;
}

/**
 * How the HUD shows on a frame: its opacity (0–1), and, while its numbers run to new values
 * after a transition, the beatmap time whose values they come from and how far they are
 * (0 = those values, 1 = the frame's own).
 */
export interface HudBlend {
  opacity: number;
  carry: { from: number; amount: number } | null;
}

/**
 * What one instant of the video shows (see {@link programFrameAt}). Times are beatmap ms;
 * `progress` is 0–1 through the clip.
 */
export type ProgramFrame =
  | { kind: 'scene'; scene: SceneKind; sceneTime: number; sceneDuration: number }
  | { kind: 'gameplay'; time: number; hud: HudBlend }
  /** Fade through black: the play at `time`, covered by black of opacity `black`. */
  | { kind: 'fade'; time: number; black: number; hud: HudBlend }
  /** The play at `from` and at `to`, the second over the first with opacity `mix`. */
  | { kind: 'crossfade'; from: number; to: number; mix: number; hud: HudBlend }
  /**
   * The skipped part at `time`, sped up `speed` times; ghost frames trail behind it
   * (`ghostStep` beatmap ms apart; the renderer blends 4).
   */
  | { kind: 'fastForward'; time: number; speed: number; ghostStep: number; progress: number }
  /** The first frame of the next segment (`time`), dimmed, under the time skip card. */
  | { kind: 'card'; time: number; skippedFrom: number; skippedTo: number; progress: number }
  /** The failure effect at `progress`, over the play frozen (or slowing) at the fail. */
  | { kind: 'failEffect'; style: FailureStyle; at: number; progress: number };
/** After a cut, the HUD's numbers run to their new values over this long (video ms). */
const HUD_CARRY_AFTER_CUT_MS = 450;
/** A hidden HUD fades back in over this long after a transition, and out over at most this long in one (video ms). */
const HUD_FADE_MS = 300;
/**
 * The ghost frames of a fast-forward are as far apart as the beatmap time this many video ms of
 * it cover, and at most `MAX_GHOST_STEP_MS` beatmap ms.
 */
const GHOST_STEP_VIDEO_MS = 9;
const MAX_GHOST_STEP_MS = 180;

/**
 * Builds the time line: the enabled intro scenes (player card, then beatmap card), the kept
 * segments with their transitions (the whole play when there are none), then for a play that
 * fails inside the last kept segment the failure effect and card (and the outro only when
 * `continueToOutro`), otherwise the outro. Segments are clamped to the play's extent; a segment
 * after the fail is dropped, one across it ends there.
 *
 * Throws a `RangeError` for settings `checkExportJob` would reject (unsorted or overlapping
 * segments, lengths out of range), and when there are segments but none of them keeps anything
 * of the play (all of them after the fail, or outside the play): such a video would show none of
 * what the user chose. The segment editor never makes such a list, since it only lets segments
 * be kept up to the end of the play (the fail, for a failed play).
 */
export function buildProgram(settings: ProgramSettings, play: PlayExtent): ProgramTimeline {
  checkPlay(play);
  checkSettings(settings);
  const rate = play.clockRate;
  const clips: ProgramClip[] = [];
  let at = 0;
  const scene = (kind: SceneKind, duration: number): void => {
    clips.push({ kind: 'scene', scene: kind, start: at, duration });
    at += duration;
  };
  const { intro, outro, failure } = settings;
  if (intro.playerCard.enabled) scene('playerCard', intro.playerCard.durationMs);
  if (intro.beatmapCard.enabled) scene('beatmapCard', intro.beatmapCard.durationMs);

  const kept = keptParts(settings.segments, play);
  kept.forEach((part, i) => {
    const before = kept[i - 1];
    if (before) {
      const transition = settings.segments[before.segment]?.transition ?? DEFAULT_TRANSITION;
      const { kind, duration } = playedTransition(transition, before, part, rate);
      clips.push({
        kind: 'transition',
        transition: kind,
        start: at,
        duration,
        from: before.end,
        to: part.start,
        settings: { ...transition },
      });
      at += duration;
    }
    const duration = (part.end - part.start) / rate;
    clips.push({
      kind: 'gameplay',
      start: at,
      duration,
      from: part.start,
      to: part.end,
      segment: part.segment,
    });
    at += duration;
  });

  const last = kept[kept.length - 1];
  const fail = play.failTime;
  const failsInLast = last !== undefined && fail !== null && fail > last.start && fail <= last.end;
  if (failsInLast) {
    clips.push({
      kind: 'failEffect',
      style: failure.style,
      start: at,
      duration: failure.effectMs,
      at: fail,
    });
    at += failure.effectMs;
    if (failure.showCard) scene('failCard', failure.cardMs);
  }
  if (outro.results.enabled && (!failsInLast || failure.continueToOutro)) {
    scene('results', outro.results.durationMs);
  }
  return { clips, durationMs: at, play: { ...play }, hudContinuity: settings.hudContinuity };
}

/**
 * What the video shows at video time `videoMs` (clamped to the time line). With `clip`, the
 * index of a clip, the instant is read within that clip, extending its mapping past its ends:
 * the subframes of a motion-blurred frame use the clip of the frame's own time, so that no
 * frame blends two shots.
 */
export function programFrameAt(
  timeline: ProgramTimeline,
  videoMs: number,
  clip?: number,
): ProgramFrame {
  const time = clip === undefined ? clampTo(videoMs, 0, timeline.durationMs) : videoMs;
  const index = clip ?? clipIndexAt(timeline, time);
  const current = timeline.clips[index];
  if (current === undefined) throw new RangeError(`No clip ${index} in the time line`);
  const x = time - current.start;
  switch (current.kind) {
    case 'scene':
      return {
        kind: 'scene',
        scene: current.scene,
        sceneTime: x,
        sceneDuration: current.duration,
      };
    case 'failEffect':
      return {
        kind: 'failEffect',
        style: current.style,
        at: current.at,
        progress: fraction(x, current.duration),
      };
    case 'gameplay':
      return {
        kind: 'gameplay',
        time: gameplayTime(current.from, current.start, time, timeline.play.clockRate),
        hud: hudAfter(timeline, timeline.clips[index - 1], x),
      };
    case 'transition':
      return transitionFrame(timeline, current, x);
  }
}

/** Index of the clip that video time `videoMs` falls in (the last clip at and after the end). */
export function clipIndexAt(timeline: ProgramTimeline, videoMs: number): number {
  const { clips } = timeline;
  if (clips.length === 0) throw new RangeError('The time line has no clips');
  if (videoMs >= timeline.durationMs) return clips.length - 1;
  if (!(videoMs > 0)) return clips.findIndex((clip) => clip.duration > 0);
  // The last clip starting at or before `videoMs`: of a cut (no length) and the clip after it,
  // which start together, that is the one after it.
  let low = 0;
  let high = clips.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (clips[middle]!.start <= videoMs) low = middle;
    else high = middle - 1;
  }
  return low;
}

// ---- Building -----------------------------------------------------------------------------

/** A kept part of the play, beatmap ms, and the index of its segment in the settings. */
interface Part {
  start: number;
  end: number;
  segment: number;
}

/**
 * The segments clamped to the play (and to its fail), without those left with nothing; the
 * whole play when there are none. Throws a `RangeError` when there are segments but none of
 * them reaches into the play.
 */
function keptParts(segments: readonly Segment[], play: PlayExtent): Part[] {
  const end = play.failTime === null ? play.end : Math.min(play.end, play.failTime);
  const parts: Part[] = [];
  segments.forEach((segment, index) => {
    const from = Math.max(play.start, segment.start);
    const to = Math.min(end, segment.end);
    if (to > from) parts.push({ start: from, end: to, segment: index });
  });
  if (segments.length === 0) return [{ start: play.start, end, segment: 0 }];
  if (parts.length === 0) {
    throw new RangeError(
      play.failTime !== null && play.failTime < play.end
        ? 'Every segment is after the fail: none of them is in the video'
        : 'No segment is inside the play: none of them is in the video',
    );
  }
  return parts;
}

/**
 * What `transition` plays between two kept parts of the play, `before` and `after` (beatmap ms),
 * and for how long (video ms): a fast-forward over a gap too short for it is a cut, and a
 * crossfade lasts at most as long as the shorter of the two parts. The editor labels a
 * transition with it, so that it shows what the video plays.
 */
export function playedTransition(
  transition: Transition,
  before: { readonly start: number; readonly end: number },
  after: { readonly start: number; readonly end: number },
  rate: number,
): { kind: TransitionKind; duration: number } {
  switch (transition.kind) {
    case 'cut':
      return { kind: 'cut', duration: 0 };
    case 'fade':
      return { kind: 'fade', duration: transition.fadeMs };
    case 'crossfade': {
      const shorter = Math.min(before.end - before.start, after.end - after.start) / rate;
      return { kind: 'crossfade', duration: Math.min(transition.crossfadeMs, shorter) };
    }
    case 'fastForward': {
      const gap = (after.start - before.end) / rate;
      if (gap < MIN_FAST_FORWARD_GAP_MS) return { kind: 'cut', duration: 0 };
      return {
        kind: 'fastForward',
        duration: Math.max(MIN_FAST_FORWARD_MS, gap / transition.speed),
      };
    }
    case 'card':
      return { kind: 'card', duration: transition.cardMs };
  }
}

function checkPlay(play: PlayExtent): void {
  if (!Number.isFinite(play.start) || !Number.isFinite(play.end) || !(play.end > play.start)) {
    throw new RangeError('The play must end after it starts');
  }
  if (!(play.clockRate > 0) || !Number.isFinite(play.clockRate)) {
    throw new RangeError('The clock rate must be a positive number');
  }
  if (play.failTime !== null && !Number.isFinite(play.failTime)) {
    throw new RangeError('The fail time must be a number');
  }
}

function checkRange(value: number, limits: { min: number; max: number }, name: string): void {
  if (!(value >= limits.min && value <= limits.max)) {
    throw new RangeError(`${name} must be ${limits.min}–${limits.max} ms`);
  }
}

function checkSettings(settings: ProgramSettings): void {
  let previousEnd = Number.NEGATIVE_INFINITY;
  settings.segments.forEach((segment, index) => {
    const name = `Segment ${index}`;
    if (!Number.isFinite(segment.start) || !Number.isFinite(segment.end)) {
      throw new RangeError(`${name} must have a start and an end`);
    }
    if (segment.end - segment.start < MIN_SEGMENT_MS) {
      throw new RangeError(`${name} must be at least ${MIN_SEGMENT_MS} ms long`);
    }
    if (segment.start < previousEnd) {
      throw new RangeError(`${name} must start after the segment before it`);
    }
    previousEnd = segment.end;
    const transition = segment.transition;
    if (!TRANSITION_KINDS.includes(transition.kind)) {
      throw new RangeError(`${name} has an unknown transition`);
    }
    for (const key of ['fadeMs', 'crossfadeMs', 'cardMs'] as const) {
      checkRange(transition[key], TRANSITION_LIMITS[key], `${name}'s ${key}`);
    }
    if (!FAST_FORWARD_SPEEDS.includes(transition.speed)) {
      throw new RangeError(`${name}'s fast-forward speed must be one of ${FAST_FORWARD_SPEEDS}`);
    }
  });
  if (!HUD_CONTINUITY.includes(settings.hudContinuity)) {
    throw new RangeError('Unknown HUD continuity');
  }
  const { intro, outro, failure } = settings;
  checkRange(intro.playerCard.durationMs, SCENE_DURATION_LIMITS, 'The player card');
  checkRange(intro.beatmapCard.durationMs, SCENE_DURATION_LIMITS, 'The beatmap card');
  checkRange(outro.results.durationMs, SCENE_DURATION_LIMITS, 'The results');
  if (!FAILURE_STYLES.includes(failure.style)) throw new RangeError('Unknown failure style');
  checkRange(failure.effectMs, FAILURE_LIMITS.effectMs, 'The failure effect');
  checkRange(failure.cardMs, FAILURE_LIMITS.cardMs, 'The failure card');
}

// ---- Frames -------------------------------------------------------------------------------

type TransitionClip = Extract<ProgramClip, { kind: 'transition' }>;

const FULL_HUD: Readonly<HudBlend> = Object.freeze({ opacity: 1, carry: null });

function clampTo(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** How far `x` is through `duration`, 0–1 (1 for a clip without length). */
function fraction(x: number, duration: number): number {
  return duration > 0 ? clampTo(x / duration, 0, 1) : 1;
}

/** Eases in and out (quadratic), 0–1 to 0–1. */
function ease(u: number): number {
  return u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
}

/** The HUD `x` video ms into a gameplay clip, after the clip `before` it. */
function hudAfter(timeline: ProgramTimeline, before: ProgramClip | undefined, x: number): HudBlend {
  if (before?.kind !== 'transition') return { ...FULL_HUD };
  if (timeline.hudContinuity === 'hide') {
    return { opacity: fraction(x, HUD_FADE_MS), carry: null };
  }
  // After a transition with a length, the numbers have already run to their new values.
  if (before.duration > 0 || x >= HUD_CARRY_AFTER_CUT_MS) return { ...FULL_HUD };
  return {
    opacity: 1,
    carry: { from: before.from, amount: ease(fraction(x, HUD_CARRY_AFTER_CUT_MS)) },
  };
}

/** The HUD `x` video ms into a fade or crossfade, whose numbers run from the end of the segment before by `amount`. */
function hudDuring(
  timeline: ProgramTimeline,
  clip: TransitionClip,
  x: number,
  amount: number,
): HudBlend {
  if (timeline.hudContinuity === 'hide') {
    return { opacity: 1 - fraction(x, Math.min(HUD_FADE_MS, clip.duration / 2)), carry: null };
  }
  return { opacity: 1, carry: { from: clip.from, amount } };
}

function transitionFrame(timeline: ProgramTimeline, clip: TransitionClip, x: number): ProgramFrame {
  const { play } = timeline;
  const rate = play.clockRate;
  const inPlay = (time: number): number => clampTo(time, play.start, play.end);
  const d = clip.duration;
  const u = fraction(x, d);
  switch (clip.transition) {
    case 'cut':
      // No length: only read when asked for by index; it shows the start of the next segment.
      return { kind: 'gameplay', time: clip.to + x * rate, hud: hudAfter(timeline, clip, x) };
    case 'fade': {
      const half = d / 2;
      if (x < half) {
        return {
          kind: 'fade',
          time: inPlay(clip.from + x * rate),
          black: fraction(x, half),
          hud: hudDuring(timeline, clip, x, 0),
        };
      }
      return {
        kind: 'fade',
        time: inPlay(clip.to - (d - x) * rate),
        black: fraction(d - x, half),
        hud: hudDuring(timeline, clip, x, ease(fraction(x - half, half))),
      };
    }
    case 'crossfade':
      return {
        kind: 'crossfade',
        from: inPlay(clip.from + x * rate),
        to: inPlay(clip.to - (d - x) * rate),
        mix: ease(u),
        hud: hudDuring(timeline, clip, x, ease(u)),
      };
    case 'fastForward': {
      const covered = clip.to - clip.from;
      const perVideoMs = d > 0 ? covered / d : 0;
      return {
        kind: 'fastForward',
        time: inPlay(clip.from + x * perVideoMs),
        speed: clip.settings.speed,
        ghostStep: Math.min(MAX_GHOST_STEP_MS, perVideoMs * GHOST_STEP_VIDEO_MS),
        progress: u,
      };
    }
    case 'card':
      return {
        kind: 'card',
        time: clip.to,
        skippedFrom: clip.from,
        skippedTo: clip.to,
        progress: u,
      };
  }
}
