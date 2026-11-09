/**
 * The messages between the page, the mix worker and the audio worklet of the studio's preview.
 *
 *   page → worker:    `assets` (the decoded sound the plans refer to), `link` (a port to the
 *                     worklet), `begin` (what to mix), `stop`
 *   page → worklet:   `playing`, `clear`
 *   worker → worklet: `chunk` (mixed sound, over the linked port)
 *   worker → page:    `levels` (the peaks of the tracks and of the mix in a chunk), `loudness`
 *                     (what a `measure` found)
 *   worklet → page:   `tick` (where it plays, how much it holds)
 *   worklet → worker: `tick` (the same, over the linked port: it tells how much to mix)
 */

import type { MixPlan, Pcm } from '../../export/audio/mix-types.ts';
import type { FeedStart } from './mix-feeder.ts';
import type { LoudnessResult } from './loudness-status.ts';
import type { Chunk } from './preview-stream.ts';

export type ToWorker =
  | {
      readonly type: 'assets';
      readonly music: Pcm | null | undefined;
      readonly samples: readonly [string, Pcm][];
    }
  | { readonly type: 'link'; readonly port: MessagePort }
  | { readonly type: 'begin'; readonly start: FeedStart }
  /**
   * Measures the whole mix of `plan` as the export does and tells the worklet the gain that
   * brings it to `target` LUFS (1 without a plan); a newer `measure` gives the older one up. A
   * measure with a plan answers with `loudness` (`id` says which one), unless it was given up.
   */
  | {
      readonly type: 'measure';
      readonly id: number;
      readonly plan: MixPlan | null;
      readonly target: number | null;
    }
  | { readonly type: 'stop' };

export type ToWorklet =
  | { readonly type: 'link'; readonly port: MessagePort }
  | { readonly type: 'playing'; readonly playing: boolean }
  /** How many frames the sound takes from the worklet to the speakers. */
  | { readonly type: 'latency'; readonly frames: number }
  | { readonly type: 'clear' };

/** What the worklet says every few milliseconds. */
export interface Tick {
  readonly type: 'tick';
  /** The video frame it plays now; null before any sound came. */
  readonly video: number | null;
  /** Which mixing (`FeedStart.gen`) the sound it plays now is of. */
  readonly gen: number | null;
  /** Frames it holds ready to play. */
  readonly buffered: number;
  /** The `seq` of the last chunk it took in (those after it are still on their way). */
  readonly seq: number;
  readonly playing: boolean;
  /** It has nothing to play although it should: the sound stopped, and the clock with it. */
  readonly starved: boolean;
  /** The video's sound is all played. */
  readonly drained: boolean;
  /** The audio context's time (s) when it was said. */
  readonly time: number;
}

/** What the worker sends the worklet over the linked port. */
export type ToStream =
  | ({ readonly type: 'chunk'; readonly seq: number } & Chunk)
  | { readonly type: 'end' }
  /** The loudness normalisation's gain: the sound is multiplied by it from now on (ramped). */
  | { readonly type: 'gain'; readonly gain: number };

/** What the worker tells the page. */
export type ToPage =
  | LevelsMessage
  /** What the `measure` of `id` found; `result` is null when the mix could not be measured. */
  | { readonly type: 'loudness'; readonly id: number; readonly result: LoudnessResult | null };

export interface LevelsMessage {
  readonly type: 'levels';
  /** Which mixing (`FeedStart.gen`) and which video frame (at `PREVIEW_RATE`) the chunk starts at. */
  readonly gen: number;
  readonly video: number;
  /** Peak per `METER_BLOCK` frames of the chunk: the whole mix (after the normalisation), and each track by id. */
  readonly master: Float32Array;
  readonly tracks: Readonly<Record<string, Float32Array>>;
}
