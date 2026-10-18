/**
 * Public data types of the gameplay renderer.
 *
 * The renderer owns no game rules: everything it shows that depends on play
 * (judgements, slider tracking, spinner rotation, HUD numbers) is passed in
 * through these plain structures on every frame. They are designed so that the
 * caller can keep one set of objects alive and mutate them in place between
 * frames; the renderer never keeps references to them after `render` returns
 * and never writes to them.
 */

import type { HitWindows, ProcessedBeatmap, Rgb } from '@ord/core';
import type { SkinResolver } from '../skin/types.ts';
import type { FrameSize } from './layout.ts';

/** Judgement of a hit object. 0 is a miss. */
export type HitResult = 0 | 50 | 100 | 300;

/** State of one slider scoring point (entry of `Slider.events`). */
export const SliderEventState = {
  /** Not judged yet. */
  Pending: 0,
  Hit: 1,
  Missed: 2,
} as const;
export type SliderEventState = (typeof SliderEventState)[keyof typeof SliderEventState];

/**
 * Play state of one hit object. All times are beatmap times in milliseconds.
 *
 * A state may describe the "future": when the frame time is earlier than a
 * recorded time (for example after seeking backwards) the renderer treats that
 * part as not having happened yet.
 */
export interface ObjectPlayState {
  /**
   * Final judgement of the object, null while unjudged. For a slider this is
   * the overall judgement given when it ends, for a spinner the result at its
   * end. Drives the judgement sprite and, for circles, the hit/miss animation.
   */
  result: HitResult | null;
  /** When `result` was given. Only read when `result` is not null. */
  judgedAt: number;

  /**
   * Sliders: when the head was hit or found missed, null while pending.
   * Whether it was a hit is `sliderEvents[0]`.
   */
  headJudgedAt: number | null;
  /**
   * Sliders: one {@link SliderEventState} per entry of `Slider.events`, same
   * order. Null is the same as all pending. Ticks, repeats and the tail are
   * animated at their own event times, so only the head needs a time.
   */
  sliderEvents: ArrayLike<number> | null;
  /** Sliders: whether the ball is being tracked right now (shows the follow circle). */
  tracking: boolean;
  /** Sliders: when `tracking` last changed, null if it never did. */
  trackingChangedAt: number | null;

  /** Spinners: accumulated rotation of the disc in radians (clockwise positive). */
  spinnerRotation: number;
  /** Spinners: progress towards clearing, 0-1. */
  spinnerProgress: number;
  /** Spinners: spins per minute shown in the counter. */
  spinnerRpm: number;
  /** Spinners: when the required spins were reached, null while not cleared. */
  spinnerClearedAt: number | null;
}

/** A fresh state: nothing judged, nothing tracked. */
export function createObjectPlayState(): ObjectPlayState {
  return {
    result: null,
    judgedAt: 0,
    headJudgedAt: null,
    sliderEvents: null,
    tracking: false,
    trackingChangedAt: null,
    spinnerRotation: 0,
    spinnerProgress: 0,
    spinnerRpm: 0,
    spinnerClearedAt: null,
  };
}

/** One fresh state per hit object, indexed like `beatmap.hitObjects`. */
export function createObjectPlayStates(beatmap: ProcessedBeatmap): ObjectPlayState[] {
  return beatmap.hitObjects.map(() => createObjectPlayState());
}

/** Values shown by the HUD. */
export interface HudState {
  score: number;
  /** The player's current combo. */
  combo: number;
  /** 0-1; shown as a percentage with two decimals. */
  accuracy: number;
  /** 0-1. */
  health: number;
}

/** Cursor position in osu! pixels (may lie outside the playfield). */
export interface CursorState {
  x: number;
  y: number;
  /** True while any click key is held; expands the cursor when the skin asks for it. */
  pressed: boolean;
}

/** The song progress pie next to the accuracy. */
export interface SongProgressState {
  /** 0-1 through the intro when `intro`, otherwise through the play. */
  progress: number;
  /** Before the first object: the pie shows how much of the intro is left. */
  intro: boolean;
}

/**
 * The countdown to the end of an intro or a break: a number of seconds with a
 * bar below it that shrinks towards its centre.
 */
export interface CountdownState {
  /** Whole seconds left, at least 1. */
  remainingSeconds: number;
  /** Remaining fraction, 1 (full bar) to 0. */
  progress: number;
  /** Opacity, 0-1. */
  alpha: number;
}

/**
 * One-shot events. They are remembered by the renderer per object, so each
 * needs to be passed in one frame only (passing it again is harmless).
 */
interface ShakeNotification {
  type: 'shake';
  /** Index of the hit object to shake. */
  objectIndex: number;
  /** Beatmap time the shake starts at. */
  time: number;
}
export type RenderNotification = ShakeNotification;

/** Everything the renderer needs to draw one frame. */
export interface RenderFrame {
  /** Current beatmap time in milliseconds. May jump in either direction between frames. */
  time: number;
  /** Null hides the cursor and its trail. */
  cursor: CursorState | null;
  hud: HudState;
  /** Whether the skip button is shown. */
  showSkip: boolean;
  /** The break or intro countdown; null (or absent) when none shows. */
  countdown?: CountdownState | null;
  /** The song progress pie; null (or absent) draws none. */
  songProgress?: SongProgressState | null;
  /** One state per hit object, indexed like `beatmap.hitObjects`. */
  objects: readonly ObjectPlayState[];
  /** Events that happened since the previous frame; may be omitted or empty. */
  notifications?: readonly RenderNotification[];
}

interface RendererOptions {
  /** Hidden mod: no approach circles, early fade-out, fading slider bodies. */
  hidden: boolean;
  /** Background dim, 0 (none) to 1 (black). */
  backgroundDim: number;
  /** Size of the cursor, its middle and its trail, 1 being the skin's. 1 when absent. */
  cursorSize?: number;
  /**
   * Whether 300 judgements are left out. The other judgements still show.
   * This is a renderer option rather than a skin edit, so any skin's hit300
   * image shows again when it is turned off. False when absent.
   */
  hideHit300?: boolean;
}

/** Parts of the picture the "hide UI" toggle can hide: a part that is true is not drawn. */
export interface HiddenParts {
  /** Score, accuracy and the song progress pie. */
  score: boolean;
  combo: boolean;
  /** The health bar, the built-in one included. */
  health: boolean;
  skip: boolean;
  /** The countdown of a break and of the intro. */
  countdown: boolean;
  /** The judgement sprites. */
  judgements: boolean;
  /** The cursor and its trail. */
  cursor: boolean;
}

export interface RendererConfig {
  /**
   * Element the canvas is appended to. The output frame is shown as large
   * as fits inside it, centred (the container should centre its child).
   */
  container: HTMLElement;
  /** Size of the output frame everything is laid out in; default `OUTPUT_FRAME` (1920x1080). */
  frame?: FrameSize;
  beatmap: ProcessedBeatmap;
  /** Hit windows of the rules the beatmap is played by: a circle stays until `hit50` after its time. */
  hitWindows: Readonly<HitWindows>;
  skin: SkinResolver;
  /**
   * Combo colours to use, `Combo1` first: the result of `resolveComboColours`
   * (the beatmap's when it has any, otherwise the skin's).
   */
  comboColours: readonly Rgb[];
  /** Slider border colour from the beatmap's `[Colours]`; null uses the skin's. */
  sliderBorder?: Rgb | null;
  /** Slider track colour from the beatmap's `[Colours]`; null uses the skin's, then the combo colour. */
  sliderTrackOverride?: Rgb | null;
  /** Background image, null for a plain black background. */
  backgroundUrl: string | null;
  options: RendererOptions;
}
