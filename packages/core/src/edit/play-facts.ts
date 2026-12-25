/**
 * What a video is cut from, as far as the time line needs it: the facts of one play that are known
 * only once its replay (or Auto) is loaded, and the few rules of the play every time line model
 * shares (the shortest playfield clip, the failure styles).
 *
 * Two clocks: **beatmap time** (ms of the `.osu` file and of the song, as the engine counts) and
 * **video time** (ms from the first frame of the video). Gameplay advances `clockRate` beatmap ms
 * per video ms (1.5 with DT): the play's real speed, never the player's preview speed.
 */

import type { StoryboardContents } from '../storyboard/parts.ts';
import type { PlayTriggerEvents } from '../storyboard/fires.ts';
import type { FailingSpan } from '../storyboard/passing.ts';
import type { ElementType } from '../styles/element-types.ts';
import type { CursorPath } from './cursor-path.ts';

/**
 * Gameplay after the end of the last object that the whole play keeps, beatmap ms at rate 1
 * (scaled by the clock rate), so that the last judgements and the music's next bars are seen.
 */
export const PLAY_TAIL_MS = 2000;

/** The shortest playfield clip, beatmap ms. */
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
  /**
   * The beatmap time of the last judgement, or of the fail: from here on the result is the final
   * one. Absent: not known, and `playEnd` stands in.
   */
  decidedAt?: number;
  /** When the elements that are not always on screen can be seen (a new time line's clips of them cover only that). */
  appears: Appearances;
  /**
   * What the beatmap's storyboard holds: pictures behind the objects, pictures in front of them,
   * and its samples (the Media tab offers it only with something to put on the time line);
   * absent: no storyboard.
   */
  storyboard?: StoryboardContents;
  /** Whether the beatmap asks for the flashing lights warning of its storyboard; absent: no. */
  storyboardFlashes?: boolean;
  /**
   * When the play is failing, as the storyboard's Pass and Fail layers and its `Passing` and
   * `Failing` triggers read it (health below half); absent: passing throughout, also when nothing
   * of the storyboard reads it.
   */
  storyboardFailing?: readonly FailingSpan[];
  /**
   * What the play did that the storyboard's trigger groups wait for (the hits that count, the
   * sounds hit objects played); absent: nothing, also when the storyboard has no triggers.
   */
  storyboardTriggers?: PlayTriggerEvents;
  /** The play's cursor, which a background can follow; absent: none is known. */
  cursor?: CursorPath;
}

/**
 * The last beatmap time of the play that can be shown: its end, or the fail when sooner.
 */
export function playEnd(play: Readonly<PlayExtent>): number {
  return play.failTime === null ? play.end : Math.min(play.end, play.failTime);
}

/** Whether the play has its final result at beatmap `time` (`PlayFacts.decidedAt`). */
export function playIsDecided(facts: Readonly<PlayFacts>, time: number): boolean {
  // A time worked out from a clip's length can fall a rounding error short of it.
  return time >= (facts.decidedAt ?? playEnd(facts.play)) - 1e-3;
}

/**
 * The failure effect of a failed play: `classic`, as the game: it slows down, the playfield sinks
 * and fades with a red tint, the music winds down; or `freeze`: the frame freezes and loses its
 * colour, a FAILED stamp lands, the music fades out.
 */
export const FAILURE_STYLES = ['classic', 'freeze'] as const;
export type FailureStyle = (typeof FAILURE_STYLES)[number];
