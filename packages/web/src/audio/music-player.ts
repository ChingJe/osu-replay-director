import { ContextClock } from './context-clock.ts';
import type { ContextClockOptions } from './context-clock.ts';
import { fetchBytes } from '../fetch.ts';
import { trace } from './capture/audio-capture.ts';
import { MusicRenderer, needsStretch } from './music-render.ts';
import type { MusicSpeed } from './music-render.ts';
import { StreamedMusic } from './music-stream.ts';
import { clampVolume } from './context.ts';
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

/** How long a crossfade between two renderings of the song lasts, seconds (see `crossfadeRate`). */
const CROSSFADE = START_LEAD;

export interface MusicPlayerOptions extends ContextClockOptions {
  /** Node the music is routed to. Defaults to the context's destination. */
  destination?: AudioNodeLike;
  /**
   * How much later in its file the music is heard than the beatmap time says, ms of the file;
   * read at every start. Defaults to none.
   */
  fileOffset?: () => number;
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
 * Times are beatmap times: the position in the audio file in ms (but for `fileOffset`, which
 * moves the music and never the clock). It may be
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
 *
 * Time-stretched music (a pitch other than the rate, see {@link setRate})
 * follows the clock to within a few ms on average; each 40 ms frame of it
 * may be up to 8 ms of source time ahead or behind (8 ms divided by the
 * rate in real time: 32 ms at 0.25x), where the stretching found the best
 * match.
 */
export class MusicPlayer {
  private readonly context: AudioContextLike;
  private readonly clock: ContextClock;
  private readonly gain: GainNodeLike;
  private readonly fileOffset: () => number;
  /** The volume set (`setVolume`) and the mix's gain (`setMix`): the gain node plays their product. */
  private listening = 1;
  private mix = 1;

  private buffer: AudioBufferLike | null = null;
  /** The audio scheduled for the current anchor: one source, or a stream of rendered pieces. */
  private source: AudioBufferSourceLike | StreamedMusic | null = null;
  /** Context time (s) `source` is first heard at. */
  private sourceStart = 0;
  /** The node a time-stretched stream plays through, so that it can be faded: null for a plain source. */
  private sourceFade: GainNodeLike | null = null;
  /** Set while a crossfade starts the next source: fades it in from nothing. */
  private fadingIn = false;
  /** The rendering a crossfade is fading out, until it is over: a pause or a seek stops it at once. */
  private fading: {
    readonly source: AudioBufferSourceLike | StreamedMusic;
    readonly fade: GainNodeLike | null;
  } | null = null;
  private playbackRate = 1;
  /** Factor applied to the music's frequencies; see {@link setRate}. */
  private pitch = 1;
  /**
   * Renders the buffer time-stretched to the current speed; null when the
   * speed plays the buffer as it is.
   */
  private stretch: { readonly buffer: AudioBufferLike; readonly renderer: MusicRenderer } | null =
    null;
  private playing = false;
  /** Track time (ms) at the anchor while playing; the held position otherwise. */
  private position = 0;
  /** Context time (s) of the anchor. Only meaningful while playing. */
  private anchor = 0;

  constructor(context: AudioContextLike, options: MusicPlayerOptions = {}) {
    this.context = context;
    this.clock = new ContextClock(context, options);
    this.fileOffset = options.fileOffset ?? (() => 0);
    this.gain = context.createGain();
    this.gain.connect(options.destination ?? context.destination);
  }

  /** Sets the music. Playback in progress continues at the same position with the new audio. */
  setBuffer(buffer: AudioBufferLike | null): void {
    this.rebase(() => {
      this.buffer = buffer;
      this.updateRenderer();
    });
  }

  /** The music's volume, a gain (0..1). */
  get volume(): number {
    return this.listening;
  }

  /** Sets the music's volume, a gain (0..1), at once, also while playing. */
  setVolume(gain: number): void {
    this.listening = clampVolume(gain);
    this.gain.gain.value = this.listening * this.mix;
  }

  /**
   * Sets what the video's mix makes of the song now (a gain, 0..1), times the volume set; the
   * volume itself stays what `volume` says.
   */
  setMix(gain: number): void {
    if (gain === this.mix) return;
    this.mix = gain;
    this.gain.gain.value = this.listening * gain;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /**
   * Playback rate (1.5 for DoubleTime): beatmap time advances this many ms
   * per real ms. `pitch` is the factor applied to the music's frequencies:
   * equal to the rate (the default), the audio is simply played faster or
   * slower; any other value has the music time-stretched so that its pitch
   * changes by `pitch` only (1 keeps it). Time-stretched audio is rendered
   * about a second ahead of the clock, which costs a few ms of work whenever
   * playback (re)starts; the first stretched rate of a buffer also analyses
   * the whole buffer once (tens of ms for a song).
   */
  setRate(rate: number, pitch: number = rate): void {
    if (!(rate > 0) || !Number.isFinite(rate)) throw new RangeError(`Invalid rate: ${rate}`);
    if (!(pitch > 0) || !Number.isFinite(pitch)) throw new RangeError(`Invalid pitch: ${pitch}`);
    this.rebase(() => {
      this.playbackRate = rate;
      this.pitch = pitch;
      this.updateRenderer();
    });
  }

  /**
   * Changes the speed (and with it the pitch) to `rate` without restarting the audio: the playing
   * source's own rate is changed and the clock re-anchored where it is, so a slow-down can glide
   * (a restart is a hard stop and a gap). Possible while a source is heard that is not
   * time-stretched; returns false (nothing changed) otherwise, and the caller uses `setRate`.
   */
  glideRate(rate: number): boolean {
    const source = this.source;
    if (
      !this.playing ||
      this.stretch !== null ||
      source === null ||
      source instanceof StreamedMusic
    )
      return false;
    if (!(rate > 0) || !Number.isFinite(rate)) throw new RangeError(`Invalid rate: ${rate}`);
    const now = this.clock.now();
    // The start of a source still to come was worked out for the old rate, and cannot be moved.
    if (now < this.sourceStart) return false;
    this.position = this.trackTimeAt(now);
    this.anchor = now;
    this.playbackRate = rate;
    this.pitch = rate;
    source.playbackRate.value = rate;
    return true;
  }

  /**
   * Changes the speed and pitch like `setRate`, but the new rendering starts (`START_LEAD`
   * ahead, as every start does) while the old one keeps playing, and the two are crossfaded over
   * `CROSSFADE`: no hard stop and no gap. For a stretched song, whose rate cannot glide; a
   * paused player just takes the rate. Returns false (nothing changed) until the last start has
   * faded in: before that, letting go of the rendering it replaces would silence the song.
   */
  crossfadeRate(rate: number, pitch: number = rate): boolean {
    if (!this.playing) {
      this.setRate(rate, pitch);
      return true;
    }
    if (!(rate > 0) || !Number.isFinite(rate)) throw new RangeError(`Invalid rate: ${rate}`);
    if (!(pitch > 0) || !Number.isFinite(pitch)) throw new RangeError(`Invalid pitch: ${pitch}`);
    const now = this.clock.now();
    if (this.source !== null && now < this.sourceStart + CROSSFADE) return false;
    this.releaseFading();
    this.position = this.trackTimeAt(now);
    const old = this.source;
    const oldFade = this.sourceFade;
    this.source = null;
    this.sourceFade = null;
    this.playbackRate = rate;
    this.pitch = pitch;
    this.updateRenderer();
    this.fadingIn = true;
    try {
      this.play(now);
    } finally {
      this.fadingIn = false;
    }
    if (old === null) return true;
    const until = now + START_LEAD + CROSSFADE;
    if (oldFade !== null) {
      oldFade.gain.setValueAtTime(1, now + START_LEAD);
      oldFade.gain.linearRampToValueAtTime(0, until);
    }
    if (old instanceof StreamedMusic) old.stop(until);
    else {
      old.onended = null;
      old.stop(until);
    }
    this.fading = { source: old, fade: oldFade };
    return true;
  }

  /**
   * Starts playing from a beatmap time. A negative track time delays the
   * audio: the clock runs from the given time and the audio joins at 0.
   */
  start(beatmapTimeMs: number): void {
    this.stopSource();
    this.position = beatmapTimeMs;
    this.play();
  }

  /** Stops the audio and holds the clock at the current time. */
  pause(): void {
    if (this.playing) this.position = this.trackTime();
    this.playing = false;
    // Also when not playing: nothing may sound while the clock stands still.
    this.stopSource();
  }

  /** Continues from the held time. No effect while playing. */
  resume(): void {
    if (this.playing) return;
    this.play();
  }

  /** Jumps to a beatmap time, keeping the playing/paused state. */
  seek(beatmapTimeMs: number): void {
    this.stopSource();
    this.position = beatmapTimeMs;
    if (this.playing) this.play();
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
    this.play(now);
  }

  /**
   * Plays from `position`, anchored at context time `anchor`. When the audio
   * cannot be scheduled the player is left paused at `position` (and the
   * error rethrown), so that it never claims to play while nothing runs.
   */
  private play(anchor?: number): void {
    try {
      this.schedule(anchor);
    } catch (error) {
      this.playing = false;
      this.stopSource();
      throw error;
    }
    this.playing = true;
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
    // Context time at which the start of the file is reached (in the future during lead-in).
    const trackStart = anchor - (this.position + this.fileOffset()) / 1000 / rate;
    const when = Math.max(anchor + START_LEAD, trackStart);
    const bufferOffset = Math.max(0, (when - trackStart) * rate);
    if (bufferOffset >= buffer.duration) return;
    this.sourceStart = when;

    // The label is only built in test builds.
    if (__ORD_TEST_HOOKS__) {
      trace('player', `music source start at ${when.toFixed(3)} from ${bufferOffset.toFixed(3)} s`);
    }
    const renderer = this.stretch?.renderer;
    if (renderer !== undefined) {
      // A stream plays through a node of its own, which a crossfade can ramp.
      const fade = this.context.createGain();
      fade.connect(this.gain);
      if (this.fadingIn) {
        fade.gain.value = 0;
        fade.gain.setValueAtTime(0, when);
        fade.gain.linearRampToValueAtTime(1, when + CROSSFADE);
      }
      this.sourceFade = fade;
      this.source = new StreamedMusic({
        context: this.context,
        destination: fade,
        renderer,
        sampleRate: buffer.sampleRate,
        when,
        position: bufferOffset * buffer.sampleRate,
        sourceLength: buffer.length,
      });
      return;
    }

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

  /**
   * Makes `stretch` the time-stretching renderer of the buffer at the
   * current speed, or null when the speed needs none. Done when the buffer
   * or the speed is set, so that starting and seeking never pay for
   * analysing the buffer.
   */
  private updateRenderer(): void {
    const { buffer } = this;
    const speed: MusicSpeed = { rate: this.playbackRate, pitch: this.pitch };
    if (buffer === null || !needsStretch(speed)) {
      this.stretch = null;
      return;
    }
    const current = this.stretch;
    if (
      current?.buffer === buffer &&
      current.renderer.speed.rate === speed.rate &&
      current.renderer.speed.pitch === speed.pitch
    ) {
      return;
    }
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
      buffer.getChannelData(c),
    );
    const renderer = new MusicRenderer({ channels, sampleRate: buffer.sampleRate }, speed);
    this.stretch = { buffer, renderer };
  }

  /** Stops the rendering a crossfade is fading out, at once, and lets go of its nodes. */
  private releaseFading(): void {
    const fading = this.fading;
    if (fading === null) return;
    this.fading = null;
    const { source, fade } = fading;
    fade?.disconnect();
    if (source instanceof StreamedMusic) {
      source.stop();
      return;
    }
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
    source.disconnect();
  }

  private stopSource(): void {
    this.releaseFading();
    const source = this.source;
    if (source === null) return;
    trace('player', 'music source stop');
    this.source = null;
    this.sourceFade?.disconnect();
    this.sourceFade = null;
    if (source instanceof StreamedMusic) {
      source.stop();
      return;
    }
    source.onended = null;
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
    source.disconnect();
  }
}
