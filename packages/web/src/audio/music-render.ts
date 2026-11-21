import { TempoStretcher } from './time-stretch.ts';
import type { PcmSource } from './time-stretch.ts';

/** How the music is played back. */
export interface MusicSpeed {
  /** Source frames per output frame: 1.5 plays the music in two thirds of the time. */
  readonly rate: number;
  /**
   * Factor applied to every frequency. Equal to `rate`, the music is simply
   * played faster (higher) or slower (lower); 1 keeps the pitch whatever the
   * rate. The tempo change that is left, `rate / pitch`, is done by
   * time-stretching.
   */
  readonly pitch: number;
}

/**
 * Frames of the stretched stream read at once for resampling. The history
 * kept for interpolation never holds much more than one block, so its size
 * does not grow with the length of the music.
 */
const HISTORY_BLOCK = 1024;

/** Rates closer to 1 than this are treated as 1. */
const UNITY_TOLERANCE = 1e-9;

/** Whether `speed` needs time-stretching, i.e. changes the tempo by more than its pitch. */
export function needsStretch(speed: MusicSpeed): boolean {
  return Math.abs(speed.rate / speed.pitch - 1) > UNITY_TOLERANCE;
}

/**
 * Whether `speed` plays the music frame for frame (no time-stretching, no resampling): output
 * frame j is then source frame `position + j`, so a render can start at any frame with the
 * same samples as one that went on from the start.
 */
export function playsFrameForFrame(speed: MusicSpeed): boolean {
  return !needsStretch(speed) && Math.abs(speed.pitch - 1) <= UNITY_TOLERANCE;
}

/** A source of frames that can start anywhere: the source itself or a stretched stream. */
interface FrameStream {
  seek(position: number): void;
  /** Goes on from another array that starts `delta` source frames later (see `TempoStretcher.rebase`). */
  rebase(source: PcmSource, delta: number): void;
  read(out: readonly Float32Array[], offset: number, count: number): void;
}

/** The source as it is; silence outside it. */
class SourceStream implements FrameStream {
  private channels: readonly Float32Array[];
  private position = 0;

  constructor(channels: readonly Float32Array[]) {
    this.channels = channels;
  }

  seek(position: number): void {
    this.position = position;
  }

  rebase(source: PcmSource, delta: number): void {
    this.channels = source.channels;
    this.position -= delta;
  }

  read(out: readonly Float32Array[], offset: number, count: number): void {
    const length = this.channels[0]?.length ?? 0;
    const from = Math.min(length, Math.max(0, this.position));
    const to = Math.min(length, Math.max(0, this.position + count));
    for (let c = 0; c < out.length; c++) {
      const target = out[c]!;
      target.fill(0, offset, offset + count);
      if (to > from) {
        target.set(this.channels[c]!.subarray(from, to), offset + (from - this.position));
      }
    }
    this.position += count;
  }
}

/**
 * Renders music at a {@link MusicSpeed}: time-stretched to the tempo
 * `rate / pitch` (pitch kept), then resampled by `pitch` (cubic
 * interpolation). The output has the source's sample rate.
 *
 * The output is a stream: after `seek(position)`, output frame j corresponds
 * to source frame `position + j x rate` (fractional positions are allowed),
 * and successive `render` calls continue it seamlessly, so it can be produced
 * a little at a time for playback or all at once for an export.
 */
export class MusicRenderer {
  readonly speed: MusicSpeed;
  /** Channels of the output: those of the source. */
  readonly channelCount: number;
  private readonly stream: FrameStream;
  private readonly tempo: number;
  private readonly resample: boolean;

  /** Frames of the stream read so far that interpolation may still need, per channel. */
  private history: Float32Array[];
  /** Stream index of `history[c][0]`. */
  private historyStart = 0;
  /** Number of valid frames in `history`. */
  private historyLength = 0;
  /** Stream position (fractional) of output frame 0 since the last seek. */
  private streamOrigin = 0;
  /** Output frames rendered since the last seek. */
  private rendered = 0;

  constructor(source: PcmSource, speed: MusicSpeed) {
    for (const value of [speed.rate, speed.pitch]) {
      if (!(value > 0) || !Number.isFinite(value)) throw new RangeError(`Invalid speed: ${value}`);
    }
    this.speed = speed;
    this.channelCount = source.channels.length;
    this.tempo = speed.rate / speed.pitch;
    this.stream = needsStretch(speed)
      ? new TempoStretcher(source, this.tempo)
      : new SourceStream(source.channels);
    this.resample = Math.abs(speed.pitch - 1) > UNITY_TOLERANCE;
    this.history = source.channels.map(() => new Float32Array(0));
    this.seek(0);
  }

  /**
   * Goes on from `source`, which holds the same audio as the source being read but starts `delta`
   * frames later (a multiple of the stretcher's decimation, `analysisFactor`): the output goes on
   * without a seam, as if the whole audio had been one array.
   */
  rebase(source: PcmSource, delta: number): void {
    this.stream.rebase(source, delta);
  }

  /** Restarts the output at source frame `position`. */
  seek(position: number): void {
    const whole = Math.floor(position);
    this.stream.seek(whole);
    // A stream frame stands for `tempo` source frames.
    this.streamOrigin = this.resample ? (position - whole) / this.tempo : 0;
    // Interpolating the first frames needs the one before the stream's
    // start: silence.
    this.reserve(1);
    for (const h of this.history) h[0] = 0;
    this.historyStart = -1;
    this.historyLength = 1;
    this.rendered = 0;
  }

  /**
   * The next `count` output frames, one array per channel: written into
   * `out` (arrays of at least `count` frames) when given, else new arrays.
   */
  render(
    count: number,
    out: Float32Array[] = Array.from({ length: this.channelCount }, () => new Float32Array(count)),
  ): Float32Array[] {
    if (!this.resample) {
      this.stream.read(out, 0, count);
      return out;
    }

    const { pitch } = this.speed;
    for (let j = 0; j < count; j++) {
      const x = this.streamOrigin + (this.rendered + j) * pitch;
      const i = Math.floor(x);
      const t = x - i;
      this.ensure(i - 1, i + 2);
      const at = i - 1 - this.historyStart;
      for (let c = 0; c < this.channelCount; c++) {
        const h = this.history[c]!;
        out[c]![j] = catmullRom(h[at]!, h[at + 1]!, h[at + 2]!, h[at + 3]!, t);
      }
    }
    this.rendered += count;
    return out;
  }

  /**
   * Makes stream frames `first` to `last` available in `history`, dropping
   * the frames before `first`, which never decreases between seeks.
   */
  private ensure(first: number, last: number): void {
    const drop = Math.min(this.historyLength, first - this.historyStart);
    if (drop > 0) {
      for (const h of this.history) h.copyWithin(0, drop, this.historyLength);
      this.historyStart += drop;
      this.historyLength -= drop;
    }
    const end = this.historyStart + this.historyLength;
    if (last < end) return;

    // Read a block at once rather than frame by frame.
    const block = Math.max(last + 1 - end, HISTORY_BLOCK);
    this.reserve(this.historyLength + block);
    this.stream.read(this.history, this.historyLength, block);
    this.historyLength += block;
  }

  private reserve(capacity: number): void {
    if (capacity <= (this.history[0]?.length ?? 0)) return;
    this.history = this.history.map((old) => {
      const grown = new Float32Array(Math.max(capacity, 2 * old.length));
      grown.set(old.subarray(0, this.historyLength));
      return grown;
    });
  }
}

/** Catmull-Rom spline between `p1` (t = 0) and `p2` (t = 1). */
function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return (
    p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))
  );
}
