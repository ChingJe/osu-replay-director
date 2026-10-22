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

/**
 * Builds the time line: the enabled intro scenes (player card, then beatmap card), the kept
 * segments with their transitions (the whole play when there are none), then for a play that
 * fails inside the last kept segment the failure effect and card (and the outro only when
 * `continueToOutro`), otherwise the outro. Segments are clamped to the play's extent; a segment
 * after the fail is dropped, one across it ends there.
 *
 * Throws a `RangeError` for settings `checkExportJob` would reject (unsorted or overlapping
 * segments, lengths out of range).
 */
export function buildProgram(settings: ProgramSettings, play: PlayExtent): ProgramTimeline {
  void settings;
  void play;
  throw new Error('not implemented');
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
  void timeline;
  void videoMs;
  void clip;
  throw new Error('not implemented');
}

/** Index of the clip that video time `videoMs` falls in (the last clip at and after the end). */
export function clipIndexAt(timeline: ProgramTimeline, videoMs: number): number {
  void timeline;
  void videoMs;
  throw new Error('not implemented');
}
