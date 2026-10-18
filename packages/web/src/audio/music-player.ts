import { ContextClock } from './context-clock.ts';
import type { ContextClockOptions } from './context-clock.ts';
import { fetchBytes } from '../fetch.ts';
import type {
  AudioBufferLike,
  AudioBufferSourceLike,
  AudioContextLike,
  AudioNodeLike,
  FetchBytes,
  GainNodeLike,
} from './context.ts';

/**
 * Seconds between a (re)start request and the first audible sample. Starting
 * slightly in the future lets the source begin exactly on the clock instead of
 * "as soon as possible", which would be late by an unknown amount.
 */
const START_LEAD = 0.02;

export interface MusicPlayerOptions extends ContextClockOptions {
  /** Node the music is routed to. Defaults to the context's destination. */
  destination?: AudioNodeLike;
}

/** Fetches and decodes an audio file. Rejects when it cannot be fetched or decoded. */
export async function loadAudioBuffer(
  context: AudioContextLike,
  url: string,
  fetchData: FetchBytes = fetchBytes,
): Promise<AudioBufferLike> {
  return context.decodeAudioData(await fetchData(url));
}

/**
 * Plays the music and is the game clock.
 *
 * Times are beatmap times: the position in the audio file in ms. It may be
 * negative (the audio has not started yet) or beyond the end of the file (the
 * audio is over); the clock runs on in both cases.
 *
 * While playing, the time is
 * `(context time - context time at the anchor) x rate + position at the anchor`;
 * the anchor is set whenever playback (re)starts. The context time comes from
 * a {@link ContextClock}, i.e. `AudioContext.currentTime` with its steps
 * smoothed out.
 *
 * The context must be running for the clock to advance: call
 * `AudioContext.resume()` from a user gesture before `start()`.
 *
 * The context clock needs a few reads to settle. Until then `start()` may
 * take effect up to one audio callback period (about 10 ms) early, which
 * shows as the clock catching up by that much during the first frames; audio
 * and clock stay aligned with each other throughout. Calling
 * {@link currentTime} every frame, also while paused or before the start,
 * avoids it.
 */
export class MusicPlayer {
  private readonly context: AudioContextLike;
  private readonly clock: ContextClock;
  private readonly gain: GainNodeLike;

  private buffer: AudioBufferLike | null = null;
  private source: AudioBufferSourceLike | null = null;
  private playbackRate = 1;
  private playing = false;
  /** Track time (ms) at the anchor while playing; the held position otherwise. */
  private position = 0;
  /** Context time (s) of the anchor. Only meaningful while playing. */
  private anchor = 0;

  constructor(context: AudioContextLike, options: MusicPlayerOptions = {}) {
    this.context = context;
    this.clock = new ContextClock(context, options);
    this.gain = context.createGain();
    this.gain.connect(options.destination ?? context.destination);
  }

  /** Sets the music. Playback in progress continues at the same position with the new audio. */
  setBuffer(buffer: AudioBufferLike | null): void {
    this.rebase(() => {
      this.buffer = buffer;
    });
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /**
   * Playback rate (1.5 for DoubleTime). Beatmap time advances this many ms per
   * real ms. The pitch changes with the rate.
   */
  setRate(rate: number): void {
    if (!(rate > 0) || !Number.isFinite(rate)) throw new RangeError(`Invalid rate: ${rate}`);
    this.rebase(() => {
      this.playbackRate = rate;
    });
  }

  /**
   * Starts playing from a beatmap time. A negative track time delays the
   * audio: the clock runs from the given time and the audio joins at 0.
   */
  start(beatmapTimeMs: number): void {
    this.stopSource();
    this.position = beatmapTimeMs;
    this.playing = true;
    this.schedule();
  }

  /** Stops the audio and holds the clock at the current time. */
  pause(): void {
    if (!this.playing) return;
    this.position = this.trackTime();
    this.playing = false;
    this.stopSource();
  }

  /** Continues from the held time. No effect while playing. */
  resume(): void {
    if (this.playing) return;
    this.playing = true;
    this.schedule();
  }

  /** Jumps to a beatmap time, keeping the playing/paused state. */
  seek(beatmapTimeMs: number): void {
    this.stopSource();
    this.position = beatmapTimeMs;
    if (this.playing) this.schedule();
  }

  /**
   * Beatmap time now, in ms. While playing it never decreases from one call
   * to the next, except through `seek` or `start`.
   */
  currentTime(): number {
    return this.trackTime();
  }

  /**
   * Context time (seconds, the timebase of `AudioBufferSourceNode.start`) at
   * which the clock reaches `beatmapTimeMs`, at the current rate; in the past
   * for an earlier time. Null while not playing: nothing is scheduled then.
   * The mapping changes with every start, resume, seek and rate change, so
   * sounds scheduled with it must be scheduled again after those.
   */
  contextTimeAt(beatmapTimeMs: number): number | null {
    if (!this.playing) return null;
    return this.anchor + (beatmapTimeMs - this.position) / 1000 / this.playbackRate;
  }

  /** Stops the audio and disconnects from the output. The player must not be used afterwards. */
  dispose(): void {
    this.pause();
    this.gain.disconnect();
  }

  private trackTime(): number {
    // Read the context clock even when its value is not needed: its estimate
    // improves with every sample, so it is already settled when play starts.
    const contextTime = this.clock.now();
    return this.playing ? this.trackTimeAt(contextTime) : this.position;
  }

  private trackTimeAt(contextTime: number): number {
    const elapsed = Math.max(0, contextTime - this.anchor);
    return this.position + elapsed * 1000 * this.playbackRate;
  }

  /** Applies a change that invalidates the scheduled source, keeping the current time. */
  private rebase(change: () => void): void {
    if (!this.playing) {
      change();
      return;
    }
    const now = this.clock.now();
    this.position = this.trackTimeAt(now);
    this.stopSource();
    change();
    this.schedule(now);
  }

  /**
   * Anchors the clock at `position` at context time `anchor` (now) and
   * schedules the audio to match.
   */
  private schedule(anchor: number = this.clock.now()): void {
    this.anchor = anchor;

    const buffer = this.buffer;
    if (buffer === null) return;

    const rate = this.playbackRate;
    // Context time at which track time 0 is reached (in the future during lead-in).
    const trackStart = anchor - this.position / 1000 / rate;
    const when = Math.max(anchor + START_LEAD, trackStart);
    const bufferOffset = Math.max(0, (when - trackStart) * rate);
    if (bufferOffset >= buffer.duration) return;

    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(this.gain);
    source.onended = () => {
      if (this.source !== source) return;
      this.source = null;
      source.disconnect();
    };
    source.start(when, bufferOffset);
    this.source = source;
  }

  private stopSource(): void {
    const source = this.source;
    if (source === null) return;
    this.source = null;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
    source.disconnect();
  }
}
