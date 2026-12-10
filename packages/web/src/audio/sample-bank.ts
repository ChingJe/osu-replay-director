import { fetchBytes } from '../fetch.ts';
import { clampVolume } from './context.ts';
import { isInaudible, isSilentFile } from './silent-file.ts';
import type {
  AudioBufferLike,
  AudioContextLike,
  AudioNodeLike,
  FetchBytes,
  GainNodeLike,
} from './context.ts';

export interface SampleBankOptions {
  /** Node the samples are routed to. Defaults to the context's destination. */
  destination?: AudioNodeLike;
  /** How sample files are fetched. Defaults to `fetch`. */
  fetchData?: FetchBytes;
}

/** A sound that was started (or scheduled) and can be changed or stopped. */
export interface SoundHandle {
  /** Playback rate of the sample (1 = as recorded); the pitch follows it. */
  setRate(rate: number): void;
  /**
   * Changes the volume (0..1, multiplied by the bank's volume) of the sound that is playing, with
   * a short ramp so that nothing clicks. Does nothing when it is the volume already.
   */
  setVolume(volume: number): void;
  /**
   * Stops the sound; a sound scheduled for later never plays. Further calls,
   * and calls after it has ended by itself, do nothing.
   */
  stop(): void;
}

/**
 * How long a change of a playing sound's volume takes (seconds). A loop's level is set once per
 * frame; a ramp of about two frames joins the steps without a click or a zipper noise, and is
 * far shorter than any fade of the mix.
 */
export const VOLUME_RAMP_SECONDS = 0.03;

/** A volume change smaller than this is not worth automation (below what is audible). */
const VOLUME_EPSILON = 1e-4;

/** The handle of a sound that does not play. */
export const SILENT_SOUND: SoundHandle = Object.freeze({ setRate() {}, setVolume() {}, stop() {} });

type Entry =
  | { readonly state: 'loading'; readonly promise: Promise<AudioBufferLike | null> }
  /** The fetch failed. Only an explicit `load()`/`preload()` tries again. */
  | { readonly state: 'failed' }
  /** `buffer` is null for a file that exists but is undecodable or empty: it stays silent. */
  | { readonly state: 'ready'; readonly buffer: AudioBufferLike | null };

/**
 * Decoded samples by URL, and their playback.
 *
 * Samples are fetched and decoded once. Playback never waits for loading:
 * a sample that is not loaded yet is skipped (and its loading is started),
 * which is why everything a beatmap can need is preloaded before play starts.
 */
export class SampleBank {
  private readonly context: AudioContextLike;
  private readonly fetchData: FetchBytes;
  private readonly output: GainNodeLike;
  private readonly entries = new Map<string, Entry>();
  /** Incremented by `dispose()`, so loads started before it are discarded. */
  private generation = 0;

  constructor(context: AudioContextLike, options: SampleBankOptions = {}) {
    this.context = context;
    this.fetchData = options.fetchData ?? fetchBytes;
    this.output = context.createGain();
    this.output.connect(options.destination ?? context.destination);
  }

  /** The volume of every sample, a gain (0..1). */
  get volume(): number {
    return this.output.gain.value;
  }

  /**
   * Sets the volume of every sample, a gain (0..1) that multiplies each one's own, at once,
   * also for sounds playing.
   */
  setVolume(gain: number): void {
    this.output.gain.value = clampVolume(gain);
  }

  /**
   * Loads a sample, once. Never rejects: resolves to null when the file
   * cannot be fetched or decoded. An undecodable or (nearly) empty file is
   * remembered as silent: skins and beatmaps use header-only `.wav` files to
   * mute a sound. A failed fetch is tried again by the next call of this
   * method (or of `preload`), but not by `play`/`playLoop`.
   */
  load(url: string): Promise<AudioBufferLike | null> {
    const existing = this.entries.get(url);
    if (existing !== undefined && existing.state !== 'failed') {
      return existing.state === 'ready' ? Promise.resolve(existing.buffer) : existing.promise;
    }

    const promise = this.fetchAndDecode(url);
    const entry: Entry = { state: 'loading', promise };
    this.entries.set(url, entry);
    return promise;
  }

  /**
   * Loads every given sample and resolves when all have settled. Returns the
   * URLs that could not be fetched (undecodable files are not failures).
   */
  async preload(urls: Iterable<string>): Promise<string[]> {
    const unique = [...new Set(urls)];
    await Promise.all(unique.map((url) => this.load(url)));
    return unique.filter((url) => this.entries.get(url)?.state !== 'ready');
  }

  /** Starts loading a sample unless it is loaded, loading, or its fetch has failed before. */
  request(url: string): void {
    if (!this.entries.has(url)) void this.load(url);
  }

  /**
   * True when the sample has been loaded (successfully or as a silent one),
   * i.e. when `play`/`playLoop` give their final result for it.
   */
  isLoaded(url: string): boolean {
    return this.entries.get(url)?.state === 'ready';
  }

  /**
   * Plays a sample once.
   * @param volume 0..1, multiplied by the bank's volume.
   * @param when Context time (seconds) to start at; now when absent or past.
   * @returns Null when nothing was played (not loaded, or a silent sample).
   *   A sample never asked for before starts loading; one whose fetch failed
   *   is not requested again from here.
   */
  play(url: string, volume = 1, when?: number): SoundHandle | null {
    return this.startSource(url, volume, false, when);
  }

  /**
   * Plays a sample in a loop, from now, until the handle is stopped. When the
   * sample is not available the handle does nothing.
   */
  playLoop(url: string, volume = 1): SoundHandle {
    return this.startSource(url, volume, true) ?? SILENT_SOUND;
  }

  /**
   * Forgets every sample and disconnects from the output; loads still under
   * way are discarded when they finish. Sounds already playing are cut off
   * with the output. The bank must not be used afterwards.
   */
  dispose(): void {
    this.generation++;
    this.entries.clear();
    this.output.disconnect();
  }

  private async fetchAndDecode(url: string): Promise<AudioBufferLike | null> {
    const generation = this.generation;
    let data: ArrayBuffer;
    try {
      data = await this.fetchData(url);
    } catch {
      if (generation === this.generation) this.entries.set(url, { state: 'failed' });
      return null;
    }

    let buffer: AudioBufferLike | null;
    try {
      buffer = isSilentFile(data) ? null : await this.context.decodeAudioData(data);
    } catch {
      buffer = null;
    }
    if (buffer !== null && isInaudible(buffer.duration)) buffer = null;
    if (generation === this.generation) {
      this.entries.set(url, { state: 'ready', buffer });
    }
    return buffer;
  }

  private startSource(
    url: string,
    volume: number,
    loop: boolean,
    when?: number,
  ): SoundHandle | null {
    const entry = this.entries.get(url);
    if (entry === undefined) {
      this.request(url);
      return null;
    }
    if (entry.state !== 'ready' || entry.buffer === null) return null;

    const gain = this.context.createGain();
    gain.gain.value = clampVolume(volume);
    gain.connect(this.output);

    const source = this.context.createBufferSource();
    source.buffer = entry.buffer;
    source.loop = loop;
    source.connect(gain);
    source.onended = () => {
      source.onended = null;
      source.disconnect();
      gain.disconnect();
    };
    // A time in the past means now; a negative or NaN one would throw.
    source.start(when !== undefined && when > 0 ? when : 0);

    let stopped = false;
    // The volume ramp in progress, to know where the gain is when the next change comes.
    let ramp = { from: gain.gain.value, to: gain.gain.value, start: 0, end: 0 };
    const gainNow = (at: number): number =>
      at >= ramp.end
        ? ramp.to
        : ramp.from + ((ramp.to - ramp.from) * (at - ramp.start)) / (ramp.end - ramp.start);
    const context = this.context;
    return {
      setVolume(volume) {
        if (stopped) return;
        const target = clampVolume(volume);
        if (Math.abs(target - ramp.to) < VOLUME_EPSILON) return;
        const at = context.currentTime;
        const from = gainNow(at);
        // Replace the ramp that is still going, from where it is now.
        gain.gain.cancelScheduledValues(at);
        gain.gain.setValueAtTime(from, at);
        gain.gain.linearRampToValueAtTime(target, at + VOLUME_RAMP_SECONDS);
        ramp = { from, to: target, start: at, end: at + VOLUME_RAMP_SECONDS };
      },
      setRate(rate) {
        if (!stopped && rate > 0 && Number.isFinite(rate)) source.playbackRate.value = rate;
      },
      stop() {
        if (stopped) return;
        stopped = true;
        // Ended by itself already: everything is released.
        if (source.onended === null) return;
        source.onended = null;
        try {
          source.stop();
        } catch {
          // Already stopped.
        }
        source.disconnect();
        gain.disconnect();
      },
    };
  }
}
