import { ContextClock } from './context-clock.ts';
import type { ContextClockOptions } from './context-clock.ts';
import { clampVolume, fetchBytes } from './context.ts';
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
 * Two time scales are used:
 *
 * - *track time*: position in the audio file in ms. It may be negative (the
 *   audio has not started yet) or beyond the end of the file (the audio is
 *   over); the clock runs on in both cases.
 * - *beatmap time* = track time + global offset. This is what every public
 *   method takes and returns.
 *
 * While playing, track time is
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
  private readonly output: AudioNodeLike;
  /** Replaced by `fadeOutAndStop`: the audio fading out keeps the old node. */
  private gain: GainNodeLike;

  private buffer: AudioBufferLike | null = null;
  private source: AudioBufferSourceLike | null = null;
  private playbackRate = 1;
  private offset = 0;
  private playing = false;
  /** Track time (ms) at the anchor while playing; the held position otherwise. */
  private position = 0;
  /** Context time (s) of the anchor. Only meaningful while playing. */
  private anchor = 0;

  constructor(context: AudioContextLike, options: MusicPlayerOptions = {}) {
    this.context = context;
    this.clock = new ContextClock(context, options);
    this.output = options.destination ?? context.destination;
    this.gain = context.createGain();
    this.gain.connect(this.output);
  }

  /** Sets the music. Playback in progress continues at the same position with the new audio. */
  setBuffer(buffer: AudioBufferLike | null): void {
    this.rebase(() => {
      this.buffer = buffer;
    });
  }

  /** Length of the music in ms; 0 when none is set. */
  get durationMs(): number {
    return this.buffer === null ? 0 : this.buffer.duration * 1000;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /**
   * True once the clock has passed the end of the audio (also when there is
   * no audio). The clock keeps running; this never stops playback by itself.
   */
  get ended(): boolean {
    return this.trackTime() >= this.durationMs;
  }

  get rate(): number {
    return this.playbackRate;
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

  get globalOffset(): number {
    return this.offset;
  }

  /**
   * Global offset in ms: `beatmap time = track time + offset`. A positive
   * value makes every object happen earlier relative to the audio. Changing
   * it shifts {@link currentTime} at once and does not touch the audio.
   */
  setGlobalOffset(offsetMs: number): void {
    this.offset = Number.isFinite(offsetMs) ? offsetMs : 0;
  }

  /** Music volume, 0..1. */
  setVolume(volume: number): void {
    this.gain.gain.value = clampVolume(volume);
  }

  get volume(): number {
    return this.gain.gain.value;
  }

  /**
   * Starts playing from a beatmap time. A negative track time delays the
   * audio: the clock runs from the given time and the audio joins at 0.
   */
  start(beatmapTimeMs: number): void {
    this.stopSource();
    this.position = beatmapTimeMs - this.offset;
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

  /**
   * Like {@link pause}, but the audio that is sounding fades out over
   * `durationMs` (a linear ramp of its gain) before it stops, and releases its
   * nodes by itself then (at once, without a fade, when the context is not
   * running). The clock holds at once and the player is ready for
   * anything right away at its regular volume, also for a new `start()` while
   * the old audio is still fading and for `dispose()`.
   */
  fadeOutAndStop(durationMs: number): void {
    if (!this.playing) return;
    this.position = this.trackTime();
    this.playing = false;
    const source = this.source;
    if (source === null) return;
    this.source = null;

    // The fading audio keeps the gain node it plays through; a fresh one at
    // the same volume takes its place, so the ramp never touches later audio.
    const tail = this.gain;
    const volume = tail.gain.value;
    this.gain = this.context.createGain();
    this.gain.gain.value = volume;
    this.gain.connect(this.output);

    const release = (): void => {
      source.onended = null;
      source.disconnect();
      tail.disconnect();
    };
    const param = tail.gain;
    const seconds = durationMs / 1000;
    try {
      // A context that is not running would freeze the ramp and the stop: the
      // audio would stay connected and sound on when the context resumes.
      const running = this.context.state === undefined || this.context.state === 'running';
      if (!running || !(seconds > 0) || !param.setValueAtTime || !param.linearRampToValueAtTime) {
        throw new Error('No fade');
      }
      const now = this.context.currentTime;
      param.setValueAtTime(volume, now);
      param.linearRampToValueAtTime(0, now + seconds);
      source.onended = release;
      source.stop(now + seconds);
    } catch {
      // Nothing to ramp with (or the source has ended): stop without a fade.
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
      release();
    }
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
    this.position = beatmapTimeMs - this.offset;
    if (this.playing) this.schedule();
  }

  /**
   * Beatmap time now, in ms. While playing it never decreases from one call
   * to the next, except through `seek`, `start` or `setGlobalOffset`.
   */
  currentTime(): number {
    return this.trackTime() + this.offset;
  }

  /**
   * Beatmap time at which a DOM event happened, from its `timeStamp`
   * (`performance.now()` timebase). The result is never later than
   * {@link currentTime} and never earlier than the last start, resume, seek
   * or rate change; while paused it is the held time.
   */
  timeAtEvent(eventTimeStampMs: number): number {
    if (!this.playing) return this.position + this.offset;
    return this.trackTimeAt(this.clock.timeAt(eventTimeStampMs)) + this.offset;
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
