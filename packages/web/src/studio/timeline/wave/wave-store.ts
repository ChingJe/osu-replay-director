/**
 * The waveforms of the timeline's sounds: asked for by a key that names the file and what is
 * measured (`WaveSource.key`), each is decoded once, reduced to peaks in a worker (the page falls
 * back to doing it in a timer when it cannot start one), and kept. A sound that is still being
 * made ready answers "not yet" and calls back when it is, so the timeline never waits for one.
 */

import { onAssetContentChanged } from '../../../render/media/asset-content.ts';
import { WAVE_BIN_MS, reducePeaks } from './peaks.ts';
import { isWaveKeyOfAsset } from './wave-keys.ts';
import type { WaveRequest, WaveResponse } from './wave-worker.ts';

/** A decoded sound: planar samples. */
export interface WavePcm {
  sampleRate: number;
  channels: Float32Array[];
}

/** A sound the waveform is drawn of. */
export interface WaveSource {
  /** Names the file (its hash, or the song's address): equal keys are one sound. */
  readonly key: string;
  /** Decodes it; null when it cannot be (a missing or silent file). */
  load(): Promise<WavePcm | null>;
  /**
   * For a sound that is not decoded whole (a media file's): the part of it that is shown, and what
   * makes its peaks part by part. `load` is not used then.
   */
  readonly parts?: { readonly shown: ShownRange; open(): WaveParts };
}

/** The part of a file's time a clip shows: from its in point for its length, wrapping when it loops. */
export interface ShownRange {
  readonly inPoint: number;
  readonly duration: number;
  readonly loop: boolean;
}

/** The peaks of a sound that are made a part at a time: one for each sound, whatever clips show it. */
export interface WaveParts {
  /**
   * The peaks for `shown`: null while none of them are made, `partial` while some are missing,
   * `failed` when none can be read (now, or at all); `onReady` is called when the answer changed.
   */
  ask(shown: ShownRange, onReady: () => void): WaveAnswer;
  /** Stops making them. */
  close(): void;
}

/** The peaks of a sound. */
export interface WavePeaks {
  readonly binMs: number;
  readonly peaks: Float32Array;
  /** How long the sound is, ms: where a looping clip starts over. */
  readonly durationMs: number;
  /** Peaks of the part asked for are missing (still being made, or not to be read now): they are 0. */
  readonly partial?: boolean;
}

/** What asking for a waveform answers: the peaks, `null` while they are made, `'failed'` for a sound with none. */
export type WaveAnswer = WavePeaks | null | 'failed';

/** The worker as the store uses it (a `Worker`, or a stand-in). */
export interface WaveWorker {
  postMessage(request: WaveRequest, transfer: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<WaveResponse>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

/** How often the page found a waveform ready, and how many it made. */
export interface WaveStats {
  /** Sounds decoded and reduced. */
  computed: number;
  /** Asks answered from what was kept. */
  hits: number;
  /** Reductions the worker did (the rest were done by the fallback). */
  workerJobs: number;
}

/** How long a worker may take for one sound before the page reduces it itself, ms. */
const WAVE_JOB_TIMEOUT_MS = 30_000;

/** A reduction the worker has been asked for. */
interface Job {
  readonly pcm: WavePcm;
  readonly resolve: (peaks: Float32Array) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class WaveformStore {
  readonly stats: WaveStats = { computed: 0, hits: 0, workerJobs: 0 };
  private readonly kept = new Map<string, WavePeaks | 'failed' | 'pending'>();
  private readonly inParts = new Map<string, WaveParts>();
  /** The reduction under way for each key: one whose key was forgotten meanwhile is not kept. */
  private readonly running = new Map<string, symbol>();
  private readonly stopListening: () => void;
  private readonly waiting = new Map<number, Job>();
  private readonly spawn: () => WaveWorker | null;
  private readonly timeoutMs: number;
  private worker: WaveWorker | null | undefined;
  private nextId = 1;
  private disposed = false;

  constructor(spawn: () => WaveWorker | null, timeoutMs = WAVE_JOB_TIMEOUT_MS) {
    this.spawn = spawn;
    this.timeoutMs = timeoutMs;
    // A linked file whose original was replaced keeps its key: what was made of it is dropped.
    this.stopListening = onAssetContentChanged((key) => this.forgetAsset(key));
  }

  /** The waveform of `source`; `onReady` is called once when one that was not ready is. */
  get(source: WaveSource, onReady: () => void): WaveAnswer {
    if (source.parts !== undefined) return this.getPart(source.key, source.parts, onReady);
    const kept = this.kept.get(source.key);
    if (kept === 'pending') return null;
    if (kept !== undefined) {
      this.stats.hits++;
      return kept;
    }
    this.kept.set(source.key, 'pending');
    const run = Symbol(source.key);
    this.running.set(source.key, run);
    void this.make(source).then((made) => {
      // A store that was disposed has no timeline to tell, and what was made of a file that
      // changed meanwhile may be of the old one.
      if (this.disposed || this.running.get(source.key) !== run) return;
      this.running.delete(source.key);
      this.kept.set(source.key, made);
      onReady();
    });
    return null;
  }

  private getPart(
    key: string,
    { shown, open }: NonNullable<WaveSource['parts']>,
    onReady: () => void,
  ): WaveAnswer {
    const parts = this.inParts.get(key) ?? open();
    this.inParts.set(key, parts);
    const answer = parts.ask(shown, () => {
      if (this.disposed || this.inParts.get(key) !== parts) return;
      this.stats.computed++;
      onReady();
    });
    if (answer !== null && (answer === 'failed' || answer.partial !== true)) this.stats.hits++;
    return answer;
  }

  /** Forgets every waveform but those of the sounds `keys` (what the time line has now). */
  keepOnly(keys: ReadonlySet<string>): void {
    for (const key of [...this.kept.keys(), ...this.inParts.keys()]) {
      if (!keys.has(key)) this.forget(key);
    }
  }

  private forget(key: string): void {
    this.kept.delete(key);
    this.running.delete(key);
    this.inParts.get(key)?.close();
    this.inParts.delete(key);
  }

  /** Forgets the waveforms made of the asset `key` (and lets go of what is under way for it). */
  private forgetAsset(key: string): void {
    for (const waveKey of [...this.kept.keys(), ...this.inParts.keys()]) {
      if (isWaveKeyOfAsset(waveKey, key)) this.forget(waveKey);
    }
  }

  /** Forgets everything kept and stops the worker; work still going on ends without a word. */
  dispose(): void {
    this.disposed = true;
    this.stopListening();
    this.stop(false);
    this.keepOnly(new Set());
  }

  /**
   * Stops the worker. What waits for it is made on the page (`remake`), or, when the store is
   * going away, dropped with empty peaks.
   */
  private stop(remake: boolean): void {
    this.worker?.terminate();
    this.worker = null;
    const jobs = [...this.waiting.values()];
    this.waiting.clear();
    for (const job of jobs) {
      if (remake) this.finish(job);
      else {
        clearTimeout(job.timer);
        job.resolve(new Float32Array(0));
      }
    }
  }

  /** Reduces a job on the page. */
  private finish(job: Job): void {
    clearTimeout(job.timer);
    job.resolve(reducePeaks(job.pcm.channels, job.pcm.sampleRate, WAVE_BIN_MS));
  }

  private async make(source: WaveSource): Promise<WavePeaks | 'failed'> {
    let pcm: WavePcm | null;
    try {
      pcm = await source.load();
    } catch (error) {
      console.warn(`The waveform of ${source.key} cannot be made:`, error);
      return 'failed';
    }
    if (this.disposed || pcm === null || pcm.channels.length === 0) return 'failed';
    const peaks = await this.reduce(pcm);
    this.stats.computed++;
    const frames = pcm.channels.reduce((most, channel) => Math.max(most, channel.length), 0);
    return { binMs: WAVE_BIN_MS, peaks, durationMs: (frames * 1000) / pcm.sampleRate };
  }

  private async reduce(pcm: WavePcm): Promise<Float32Array> {
    const worker = this.disposed ? null : this.start();
    if (worker === null) {
      // No worker: the same reduction on the page, after the frame that asked.
      await new Promise((resolve) => setTimeout(resolve, 0));
      return reducePeaks(pcm.channels, pcm.sampleRate, WAVE_BIN_MS);
    }
    const id = this.nextId++;
    // The decoder keeps the samples it gave: the worker gets copies it may own.
    const channels = pcm.channels.map((channel) => channel.slice());
    return new Promise((resolve) => {
      const job: Job = {
        pcm,
        resolve,
        // A worker that never answers must not leave the waveform loading for good: it is
        // stopped (a stuck worker would make every sound after wait as long again), and this
        // sound and all after it are made on the page.
        timer: setTimeout(() => {
          if (this.waiting.has(id)) this.stop(true);
        }, this.timeoutMs),
      };
      this.waiting.set(id, job);
      try {
        worker.postMessage(
          { id, channels, sampleRate: pcm.sampleRate, binMs: WAVE_BIN_MS },
          channels.map((channel) => channel.buffer),
        );
        this.stats.workerJobs++;
      } catch (error) {
        console.warn('The worker cannot take the sound:', error);
        this.waiting.delete(id);
        this.finish(job);
      }
    });
  }

  /** The worker, started on first use; null when the page cannot start one (or it failed). */
  private start(): WaveWorker | null {
    if (this.worker !== undefined) return this.worker;
    try {
      this.worker = this.spawn();
    } catch (error) {
      console.warn('Waveforms are made on the main thread:', error);
      this.worker = null;
    }
    const worker = this.worker;
    worker?.addEventListener('message', (event) => {
      const job = this.waiting.get(event.data.id);
      if (job === undefined) return;
      this.waiting.delete(event.data.id);
      clearTimeout(job.timer);
      job.resolve(event.data.peaks);
    });
    worker?.addEventListener('error', (event) => {
      // A worker that failed (not found, crashed) is dropped: what waited for it is made here,
      // and so is everything after.
      console.warn(
        'The waveform worker failed; waveforms are made on the main thread:',
        event.message,
      );
      if (this.worker === worker) this.stop(true);
    });
    return this.worker;
  }
}

/** The store of the page: its worker is `wave-worker.ts`. */
export function createWaveformStore(): WaveformStore {
  return new WaveformStore(
    () =>
      new Worker(new URL('./wave-worker.ts', import.meta.url), {
        type: 'module',
      }) as unknown as WaveWorker,
  );
}
