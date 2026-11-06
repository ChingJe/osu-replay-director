/**
 * What a video is cut from, as far as the time line needs it: the facts of one play that are known
 * only once its replay (or Auto) is loaded, and the few rules of the play every time line model
 * shares (the shortest gameplay clip, the failure styles, what the HUD does across a cut).
 *
 * Two clocks: **beatmap time** (ms of the `.osu` file and of the song, as the engine counts) and
 * **video time** (ms from the first frame of the video). Gameplay advances `clockRate` beatmap ms
 * per video ms (1.5 with DT): the play's real speed, never the player's preview speed.
 */

import type { ElementType } from '../styles/element-types.ts';

/**
 * Gameplay after the end of the last object that the whole play keeps, beatmap ms at rate 1
 * (scaled by the clock rate), so that the last judgements and the music's next bars are seen.
 */
export const PLAY_TAIL_MS = 2000;

/** The shortest gameplay clip, beatmap ms. */
export const MIN_SEGMENT_MS = 500;

/** A stretch of beatmap time, `[start, end)`. */
export interface BeatmapSpan {
  start: number;
  end: number;
}

/**
 * When the elements of a type that is not always on screen can be seen, in beatmap time: the skip
 * button only while the game offers to skip the intro, the countdown in the intro and the breaks.
 * A type that is not named here is seen whenever its clip is (`playAppearances` makes it).
 */
export type Appearances = Partial<Record<ElementType, readonly BeatmapSpan[]>>;

/** The extent of the play a video is cut from. */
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

/**
 * The play facts of a time line: the play's extent and rate, and the song's preview point and
 * length (the intro cards' music starts at the preview point).
 */
export interface PlayFacts {
  play: PlayExtent;
  /** The beatmap's preview point, ms of the song; null or negative (osu! files write -1) when it has none: 40 % of `songLength` is used. */
  previewTime: number | null;
  /** The length of the song, ms (> 0). */
  songLength: number;
  /** When the elements that are not always on screen can be seen (a new time line's clips of them cover only that). */
  appears: Appearances;
}

/**
 * The last beatmap time of the play that can be shown: its end, or the fail when sooner.
 */
export function playEnd(play: Readonly<PlayExtent>): number {
  return play.failTime === null ? play.end : Math.min(play.end, play.failTime);
}

/**
 * What the HUD does across a transition: `continue` keeps it and its numbers run to their new
 * values (450 ms after a cut, over the transition otherwise); `hide` fades it out for the
 * transition and back in (300 ms) after.
 */
export const HUD_CONTINUITY = ['continue', 'hide'] as const;
export type HudContinuity = (typeof HUD_CONTINUITY)[number];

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
 * The failure effect of a failed play: `classic`, as the game: it slows down, the playfield sinks
 * and fades with a red tint, the music winds down; or `freeze`: the frame freezes and loses its
 * colour, a FAILED stamp lands, the music fades out.
 */
export const FAILURE_STYLES = ['classic', 'freeze'] as const;
export type FailureStyle = (typeof FAILURE_STYLES)[number];

/** The fast-forward speeds offered: how many times the play's rate the skipped part plays at. */
export const FAST_FORWARD_SPEEDS = [8, 16, 32] as const;
export type FastForwardSpeed = (typeof FAST_FORWARD_SPEEDS)[number];

/** A gap shorter than this (video ms: the skipped beatmap time over the clock rate) is cut instead of fast-forwarded. */
export const MIN_FAST_FORWARD_GAP_MS = 1000;
/** The shortest fast-forward, video ms. */
export const MIN_FAST_FORWARD_MS = 400;
