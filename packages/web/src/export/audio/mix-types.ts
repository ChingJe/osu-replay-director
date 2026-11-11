/**
 * The data of the offline mix: what sounds when in the video (`MixPlan`), as `planMix` makes it
 * from the audio schedule and `MixRenderer` renders it. Every gain is a `Level`: a constant times
 * straight-line curves over video time, all multiplied sample by sample.
 */

import type { GainCurve } from '@ord/core';
import type { Level } from '@ord/core/edit';
import type { MusicSpeed } from '../../audio/music-render.ts';
import type { SparsePcm } from '../../render/media/sparse-pcm.ts';

/** Planar PCM: one array per channel, all the same length. */
export interface Pcm {
  readonly sampleRate: number;
  readonly channels: readonly Float32Array[];
}

/** The sound of a media file as the mixer reads it: whole, or only the windows it uses (`SparsePcm`). */
export type MixSound = Pcm | SparsePcm;

/** The classic failure's wind-down of a cue: see `WindDown` of the audio schedule. */
export interface CueWindDown {
  /** Ms of the wind-down already gone when the cue starts (a range cut off its start). */
  readonly elapsed: number;
  /** The wind-down's whole length, ms. */
  readonly total: number;
}

/** Which audio track a cue belongs to: the preview's meters add what it sounds to that track's. */
export interface Metered {
  readonly track?: string;
}

/** A stretch of the song in the video. */
export interface MusicCue extends Metered {
  /** Where it starts and how long it plays, video ms. */
  readonly at: number;
  readonly duration: number;
  /** Where in the song it starts, ms of the audio file. */
  readonly from: number;
  /** Rate and pitch, as the player's music (`MusicSpeed`). */
  readonly speed: MusicSpeed;
  /**
   * For the classic failure effect: the rate falls linearly to 0 over `total` ms (pitch follows),
   * the cue starting `elapsed` ms into it. Absent: constant.
   */
  readonly windDown?: CueWindDown;
  readonly level: Level;
}

/** One sample played in the video. */
export interface SoundCue extends Metered {
  /** Video ms. */
  readonly at: number;
  /** Key of the decoded sample in `MixAssets.samples` (its URL). */
  readonly sample: string;
  readonly level: Level;
  /** Ms of the sample already gone at `at` (a range cut into it); absent: it plays from its start. */
  readonly offset?: number;
  /**
   * For loops (slider slide, spinner spin): the sample repeats until `loopUntil` (video ms),
   * at `rate` (a constant, or a curve over video time for the spinner's rising pitch).
   */
  readonly loopUntil?: number;
  readonly rate?: number | GainCurve;
}

/** A fast-forward's whoosh: `duration` ms of it from `at`, the first `offset` ms of it already gone. */
export interface WhooshCue extends Metered {
  readonly at: number;
  readonly duration: number;
  readonly offset: number;
  readonly level: Level;
}

/** A stretch of a file's sound in the video (a video element's sound, a sound clip). */
export interface MediaCue extends Metered {
  /** Where it starts and how long it plays, video ms. */
  readonly at: number;
  readonly duration: number;
  /** Key of the decoded sound. */
  readonly sample: string;
  /** The file's time at `at`, ms (where in the file it plays from, before wrapping). */
  readonly from: number;
  /** Where the file's time wraps, ms; absent when it does not loop. */
  readonly period?: number;
  readonly level: Level;
}

export interface MixPlan {
  /** Length of the mix, ms. */
  readonly durationMs: number;
  readonly music: readonly MusicCue[];
  readonly sounds: readonly SoundCue[];
  /** The whole mix's fade in and out. */
  readonly master: GainCurve;
  readonly whooshes: readonly WhooshCue[];
  readonly media: readonly MediaCue[];
}
