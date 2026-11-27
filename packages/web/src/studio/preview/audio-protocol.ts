/**
 * The messages between the page, the mix worker and the audio worklet of the studio's preview.
 *
 *   page → worker:    `assets` (the decoded sound the plans refer to), `windows` (windows of the
 *                     sound of media files, which are sent a few at a time), `forget` (a media
 *                     sound that left the project), `link` (a port to the
 *                     worklet), `begin` (what to mix), `measure` (what to measure the loudness of),
 *                     `measureChunk` (the next stretch of it, with the windows it reads), `gain`
 *                     (the loudness normalisation's gain), `stop`
 *   page → worklet:   `playing`, `clear`
 *   worker → worklet: `chunk` (mixed sound, over the linked port)
 *   worker → page:    `levels` (the peaks of the tracks and of the mix in a chunk), `loudness`
 *                     (what a `measure` found), `started` (where to begin giving it the
 *                     mix), `progress` (how far it is), `measured` (a `measureChunk` is
 *                     mixed), `estimate` (what the song alone sounds like)
 *   worklet → page:   `tick` (where it plays, how much it holds)
 *   worklet → worker: `tick` (the same, over the linked port: it tells how much to mix)
 */

import type { MixPlan, Pcm } from '../../export/audio/mix-types.ts';
import type { FeedStart } from './mix-feeder.ts';
import type { LoudnessMeasurement } from '../../export/audio/loudness.ts';
import type { Chunk } from './preview-stream.ts';

export type ToWorker =
  | {
      readonly type: 'assets';
      readonly music: Pcm | null | undefined;
      readonly samples: readonly [string, Pcm][];
    }
  /**
   * The windows (`sound-windows.ts`) of the sound `key` of a media file, a part at a time: the
   * sound is made when it is first named, `add` holds windows (by number, with their channels)
   * and `drop` the numbers of windows to let go of.
   */
  | {
      readonly type: 'windows';
      readonly key: string;
      readonly sampleRate: number;
      /** How many frames the sound has in all (the windows hold only some). */
      readonly frames: number;
      readonly channelCount: number;
      readonly add: readonly (readonly [number, readonly Float32Array[]])[];
      readonly drop: readonly number[];
    }
  /** The sound `key` (a media file that left the project) is let go of with all its windows. */
  | { readonly type: 'forget'; readonly key: string }
  | { readonly type: 'link'; readonly port: MessagePort }
  | { readonly type: 'begin'; readonly start: FeedStart }
  /**
   * Measures the loudness of the whole mix of `plan` as the export does, and answers with
   * `loudness` (`id` says which measure) and `progress` on the way; a newer `measure` gives the
   * older one up (no answer), and one without a plan only gives up the one under way. The mix is
   * made as the page gives it the windows of the media sounds it reads, a stretch at a time
   * (`measureChunk`): the worker holds no more of them than one stretch. The worker answers
   * `started` with where the page is to begin giving the mix: a mix that is like one measured
   * before is measured from the first block that differs.
   */
  | {
      readonly type: 'measure';
      readonly id: number;
      readonly plan: MixPlan | null;
      /** The digests of the files the plan plays from (see `mixSources`): what a measure made before is compared by. */
      readonly sources: readonly (readonly [string, string])[];
    }
  /**
   * The next stretch of the measure `id`: the worker mixes (and measures) from where it is up to
   * frame `until`, with these windows of the sounds of media files (they replace those of the
   * stretch before), and answers `measured`; or `loudness`, when the mix is all measured.
   */
  | { readonly type: 'measureChunk'; readonly id: number; readonly chunk: MeasureChunk }
  /**
   * The loudness normalisation's gain: the sound is multiplied by it from now on (ramped); 1 for
   * none. `normalizing`: whether the mix is normalised at all.
   */
  | {
      readonly type: 'gain';
      readonly gain: number;
      readonly normalizing: boolean;
      /** The mixing the gain was measured for; absent: the latest the worker was given. */
      readonly gen?: number;
    }
  /** The mixing `gen` is of a project no gain was measured for: no gain waits for it. */
  | { readonly type: 'seal'; readonly gen: number }
  | { readonly type: 'stop' };

/** A stretch of the mix to measure, and the sound of the media files that it reads. */
export interface MeasureChunk {
  /** The frame (of the mix) the stretch ends at: whole blocks are mixed while the position is below it. */
  readonly until: number;
  /** Every sound read a window at a time, with the windows this stretch needs (the others are let go of). */
  readonly sounds: readonly {
    readonly key: string;
    readonly sampleRate: number;
    readonly frames: number;
    readonly channelCount: number;
    readonly windows: readonly (readonly [number, readonly Float32Array[]])[];
  }[];
}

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

/** What a test build's worklet says of every block it outputs (see `PreviewAudio.tapped`). */
export interface Tap {
  readonly type: 'tap';
  /** The audio context's frame of the block's first sample. */
  readonly frame: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
  /** The normalisation gain at the end of the block. */
  readonly norm: number;
  /** The mixing of the sound heard at the end of the block. */
  readonly gen: number | null;
}

/** What the worker sends the worklet over the linked port. */
export type ToStream =
  | ({ readonly type: 'chunk'; readonly seq: number } & Chunk)
  | { readonly type: 'end' }
  /**
   * The loudness normalisation's gain: the sound is multiplied by it from now on (ramped), once
   * the sound of the mixing `gen` (the worker's latest when it took the gain; null: none yet) is
   * heard, so that a gain that follows an edit meets the edited sound.
   */
  | {
      readonly type: 'gain';
      readonly gain: number;
      readonly gen: number | null;
      readonly normalizing: boolean;
    }
  /** The sound of the mixing `gen` is of another project than the gains held for earlier mixings. */
  | { readonly type: 'seal'; readonly gen: number };

/** What the worker tells the page. */
export type ToPage =
  | LevelsMessage
  /** What the `measure` of `id` found; `result` is null when the mix could not be measured. */
  | {
      readonly type: 'loudness';
      readonly id: number;
      readonly result: LoudnessMeasurement | null;
    }
  /** The `measure` of `id` is to be given the mix from this video time (ms) on. */
  | { readonly type: 'started'; readonly id: number; readonly fromMs: number }
  /** How much of the mix the `measure` of `id` has measured, 0–1. */
  | { readonly type: 'progress'; readonly id: number; readonly fraction: number }
  /** The stretch of the `measure` of `id` that was given last is mixed and measured; the next may come. */
  | { readonly type: 'measured'; readonly id: number }
  /** The loudness of the song alone, when it arrived (a guess at the mix's); -Infinity LUFS for a silent song. */
  | { readonly type: 'estimate'; readonly measurement: LoudnessMeasurement };

export interface LevelsMessage {
  readonly type: 'levels';
  /** Which mixing (`FeedStart.gen`) and which video frame (at `PREVIEW_RATE`) the chunk starts at. */
  readonly gen: number;
  readonly video: number;
  /** Peak per `METER_BLOCK` frames of the chunk: the whole mix (after the normalisation), and each track by id. */
  readonly master: Float32Array;
  readonly tracks: Readonly<Record<string, Float32Array>>;
}
