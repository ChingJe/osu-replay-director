import type { AudioBufferSourceLike, AudioContextLike, AudioNodeLike } from './context.ts';
import type { MusicRenderer } from './music-render.ts';

/** Length of each rendered piece of audio, in seconds of output. */
const CHUNK_SECONDS = 0.25;
/**
 * How far ahead of the context clock audio is kept rendered and scheduled,
 * in seconds. A main-thread stall shorter than this does not interrupt the
 * music; it also bounds the work done at once when playback (re)starts.
 */
const LOOKAHEAD_SECONDS = 1;
/** How often the schedule is topped up, in ms. */
const PUMP_INTERVAL_MS = 100;
/**
 * Most pieces rendered at once (a few ms of work each), so that starting
 * and topping up never hold the main thread for long. Two per interval
 * still fill the lookahead within a few intervals.
 */
const MAX_CHUNKS_PER_PUMP = 2;
/**
 * A chunk due sooner than this (seconds) can no longer be started on time:
 * the stream skips ahead instead, so that it stays on the clock.
 */
const MIN_LEAD_SECONDS = 0.01;

export interface StreamedMusicOptions {
  context: AudioContextLike;
  destination: AudioNodeLike;
  renderer: MusicRenderer;
  sampleRate: number;
  /** Context time (s) at which output frame 0 plays. */
  when: number;
  /** Source frame that output frame 0 corresponds to. */
  position: number;
  /** Frames in the source; the stream ends where the output reaches it. */
  sourceLength: number;
}

/**
 * Plays a {@link MusicRenderer}'s output on the context clock: rendered a
 * quarter of a second at a time, each piece an `AudioBufferSourceNode`
 * started exactly where the previous one ends. Half a second is scheduled
 * at once; a timer then keeps about a second scheduled ahead of the clock.
 *
 * Output frame j plays at `when + j / sampleRate` and corresponds to source
 * frame `position + j x rate`. If the timer fell so far behind that the next
 * piece would be late, the stream skips to where the clock is instead of
 * drifting.
 */
export class StreamedMusic {
  private readonly options: StreamedMusicOptions;
  private readonly rate: number;
  /** Output frames up to which the stream is scheduled. */
  private scheduled = 0;
  /** Output frames in total, up to the end of the source. */
  private readonly total: number;
  private readonly sources = new Set<AudioBufferSourceLike>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(options: StreamedMusicOptions) {
    this.options = options;
    this.rate = options.renderer.speed.rate;
    this.total = Math.max(0, Math.ceil((options.sourceLength - options.position) / this.rate));
    options.renderer.seek(options.position);
    this.pump();
    if (this.scheduled < this.total) {
      this.timer = setInterval(() => this.pump(), PUMP_INTERVAL_MS);
    }
  }

  /** Stops the audio and the timer. */
  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    for (const source of this.sources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
      source.disconnect();
    }
    this.sources.clear();
  }

  /** Renders and schedules output up to the lookahead. */
  private pump(): void {
    const { context, renderer, sampleRate, when, position } = this.options;
    const now = context.currentTime;
    const chunk = Math.max(1, Math.round(CHUNK_SECONDS * sampleRate));
    for (let n = 0; n < MAX_CHUNKS_PER_PUMP && this.scheduled < this.total; n++) {
      let at = when + this.scheduled / sampleRate;
      if (at > now + LOOKAHEAD_SECONDS) break;
      if (at < now + MIN_LEAD_SECONDS) {
        // Too late for this piece: continue from where the clock will be.
        this.scheduled = Math.ceil((now + MIN_LEAD_SECONDS - when) * sampleRate);
        if (this.scheduled >= this.total) break;
        renderer.seek(position + this.scheduled * this.rate);
        at = when + this.scheduled / sampleRate;
      }
      const count = Math.min(chunk, this.total - this.scheduled);
      this.play(renderer.render(count), at);
      this.scheduled += count;
    }
    if (this.scheduled >= this.total && this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private play(channels: Float32Array[], at: number): void {
    const { context, destination, sampleRate } = this.options;
    const buffer = context.createBuffer(channels.length, channels[0]!.length, sampleRate);
    for (let c = 0; c < channels.length; c++) buffer.getChannelData(c).set(channels[c]!);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(destination);
    source.onended = () => {
      this.sources.delete(source);
      source.disconnect();
    };
    source.start(at);
    this.sources.add(source);
  }
}
