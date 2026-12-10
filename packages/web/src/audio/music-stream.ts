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
 * Most pieces rendered by one tick of the timer (a few ms of work each),
 * so that topping up never holds the main thread for long. Starting fills
 * the whole lookahead at once, so that a stall right after it leaves no gap.
 */
const MAX_CHUNKS_PER_TICK = 2;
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
  /**
   * Context time (s) at which output frame 0 plays. It is rounded to a
   * sample of `sampleRate` (the context's rate, for decoded audio), so that
   * every piece starts on a sample.
   */
  when: number;
  /** Source frame that output frame 0 corresponds to. */
  position: number;
  /** Frames in the source; the stream ends where the output reaches it. */
  sourceLength: number;
}

/**
 * Plays a {@link MusicRenderer}'s output on the context clock: rendered a
 * quarter of a second at a time, each piece an `AudioBufferSourceNode`
 * started on the sample where the previous one ends. About a second is
 * rendered at once; a timer then keeps it topped up.
 *
 * Output frame j plays at `when + j / sampleRate` and corresponds to source
 * frame `position + j x rate`. If the timer fell so far behind that the next
 * piece would be late, the stream skips to where the clock is instead of
 * drifting.
 */
export class StreamedMusic {
  private readonly options: StreamedMusicOptions;
  private readonly rate: number;
  /** `options.when`, on a sample. */
  private readonly when: number;
  /** Output frames up to which the stream is scheduled. */
  private scheduled = 0;
  /** Output frames in total, up to the end of the source. */
  private readonly total: number;
  private readonly sources = new Set<AudioBufferSourceLike>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(options: StreamedMusicOptions) {
    this.options = options;
    this.rate = options.renderer.speed.rate;
    this.when = Math.round(options.when * options.sampleRate) / options.sampleRate;
    this.total = Math.max(0, Math.ceil((options.sourceLength - options.position) / this.rate));
    options.renderer.seek(options.position);
    this.pump(Number.POSITIVE_INFINITY);
    if (this.scheduled < this.total) {
      this.timer = setInterval(() => this.pump(MAX_CHUNKS_PER_TICK), PUMP_INTERVAL_MS);
    }
  }

  /**
   * Stops the timer, and the audio: at once, or at context time `when` (s), the pieces then
   * ending where they are (a source that is not yet playing at `when` never does).
   */
  stop(when?: number): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    for (const source of this.sources) {
      if (when === undefined) source.onended = null;
      try {
        source.stop(when);
      } catch {
        // Already stopped.
      }
      if (when === undefined) source.disconnect();
    }
    if (when === undefined) this.sources.clear();
  }

  /** Renders and schedules up to `maxChunks` pieces, as far as the lookahead. */
  private pump(maxChunks: number): void {
    const { context, renderer, sampleRate, position } = this.options;
    const { when } = this;
    const now = context.currentTime;
    const chunk = Math.max(1, Math.round(CHUNK_SECONDS * sampleRate));
    for (let n = 0; n < maxChunks && this.scheduled < this.total; n++) {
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
      this.play(count, at);
      this.scheduled += count;
    }
    if (this.scheduled >= this.total && this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Renders the next `count` frames straight into a new buffer and starts it at `at`. */
  private play(count: number, at: number): void {
    const { context, destination, renderer, sampleRate } = this.options;
    const buffer = context.createBuffer(renderer.channelCount, count, sampleRate);
    renderer.render(
      count,
      Array.from({ length: renderer.channelCount }, (_, c) => buffer.getChannelData(c)),
    );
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
