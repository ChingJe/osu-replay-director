import { clampVolume, fetchBytes } from './context.ts';
import type {
  AudioBufferLike,
  AudioBufferSourceLike,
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

/** A sample that can be stopped: a loop started by {@link SampleBank.playLoop}. */
export interface LoopHandle {
  /** Volume of this sound, 0..1 (multiplied by the bank's volume). */
  setVolume(volume: number): void;
  /** Stops the sound. Further calls, and calls after it has ended by itself, do nothing. */
  stop(): void;
}

/**
 * Decoded samples shorter than this (seconds) are treated as silence. Skins
 * and beatmaps mute a sound with a `.wav` holding no or only a few frames;
 * looping such a buffer would only produce a DC offset.
 */
const MIN_AUDIBLE_DURATION = 0.001;

const SILENT_LOOP: LoopHandle = Object.freeze({ setVolume() {}, stop() {} });

type Entry =
  | { readonly state: 'loading'; readonly promise: Promise<AudioBufferLike | null> }
  /** The fetch failed. Only an explicit `load()`/`preload()` tries again. */
  | { readonly state: 'failed' }
  /** `buffer` is null for a file that exists but is undecodable or empty: it stays silent. */
  | { readonly state: 'ready'; readonly buffer: AudioBufferLike | null };

/**
 * Decoded samples by URL, and their playback.
 *
 * Samples are fetched and decoded once. Playback is immediate and never
 * waits: a sample that is not loaded yet is skipped (and its loading is
 * started), which is why everything a beatmap can need is preloaded before
 * play starts.
 */
export class SampleBank {
  private readonly context: AudioContextLike;
  private readonly fetchData: FetchBytes;
  private readonly output: GainNodeLike;
  private readonly entries = new Map<string, Entry>();
  /** Incremented by `clear()`, so loads started before it are discarded. */
  private generation = 0;
  private playing = 0;

  constructor(context: AudioContextLike, options: SampleBankOptions = {}) {
    this.context = context;
    this.fetchData = options.fetchData ?? fetchBytes;
    this.output = context.createGain();
    this.output.connect(options.destination ?? context.destination);
  }

  /** Volume applied to every sample (the effect volume setting), 0..1. */
  setVolume(volume: number): void {
    this.output.gain.value = clampVolume(volume);
  }

  get volume(): number {
    return this.output.gain.value;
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
   * Plays a sample once, now.
   * @param volume 0..1, multiplied by the bank's volume.
   * @returns False when nothing was played (not loaded, or a silent sample).
   *   A sample never asked for before starts loading; one whose fetch failed
   *   is not requested again from here.
   */
  play(url: string, volume = 1): boolean {
    return this.startSource(url, volume, false) !== null;
  }

  /**
   * Plays a sample in a loop until the handle is stopped. When the sample is
   * not available the handle does nothing.
   */
  playLoop(url: string, volume = 1): LoopHandle {
    return this.startStoppable(url, volume, true);
  }

  /** Number of samples sounding right now: started and neither ended nor stopped. */
  get playingCount(): number {
    return this.playing;
  }

  private startStoppable(url: string, volume: number, loop: boolean): LoopHandle {
    const started = this.startSource(url, volume, loop);
    if (started === null) return SILENT_LOOP;

    const { source, gain } = started;
    const released = (): void => void this.playing--;
    let stopped = false;
    return {
      setVolume(value) {
        if (!stopped) gain.gain.value = clampVolume(value);
      },
      stop() {
        if (stopped) return;
        stopped = true;
        // Ended by itself already: everything is released.
        if (source.onended === null) return;
        source.onended = null;
        released();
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

  /** Forgets every sample. Sounds already playing are not interrupted. */
  clear(): void {
    this.generation++;
    this.entries.clear();
  }

  /** Disconnects from the output. The bank must not be used afterwards. */
  dispose(): void {
    this.clear();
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
      buffer = data.byteLength === 0 ? null : await this.context.decodeAudioData(data);
    } catch {
      buffer = null;
    }
    if (buffer !== null && !(buffer.duration >= MIN_AUDIBLE_DURATION)) buffer = null;
    if (generation === this.generation) {
      this.entries.set(url, { state: 'ready', buffer });
    }
    return buffer;
  }

  private startSource(
    url: string,
    volume: number,
    loop: boolean,
  ): { source: AudioBufferSourceLike; gain: GainNodeLike } | null {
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
      this.playing--;
      source.disconnect();
      gain.disconnect();
    };
    this.playing++;
    source.start();
    return { source, gain };
  }
}
