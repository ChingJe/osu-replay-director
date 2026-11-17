/**
 * Changes the tempo of audio without changing its pitch, by WSOLA (waveform
 * similarity overlap-add; W. Verhelst and M. Roelands, "An overlap-add
 * technique based on waveform similarity (WSOLA) for high quality time-scale
 * modification of speech", ICASSP 1993).
 *
 * The output is built from frames of the source, each `FRAME_SECONDS` long,
 * Hann-windowed and overlapped by half. The middle of frame k (where its
 * window peaks) plays at output `k x hop` and should hold the source at
 * `k x hop x tempo`; the frame is read up to `SEARCH_SECONDS` before or
 * after that instead, wherever its start best matches the natural
 * continuation of frame k - 1 (the part of the source that would follow it
 * unchanged), with a preference for the ideal position. Matching waveforms
 * are added in phase, which is what keeps tones clean. Each frame may thus
 * be up to `SEARCH_SECONDS` of source time off, which is
 * `SEARCH_SECONDS / rate` of real time (32 ms at a quarter speed); on
 * average the output stays within a few ms of the ideal timing, and it
 * never drifts, since every frame's ideal position is computed from its
 * index.
 *
 * The search runs on a mono, decimated copy of the source (computed once per
 * source and cached) and is then refined around the best match at the full
 * rate, which makes it about twenty times cheaper than a full search. The
 * preference for the ideal position applies to that coarse search only; the
 * refinement, a few samples either way, takes the best match as it is.
 *
 * Everything here works on plain `Float32Array`s, so the same code serves
 * real-time playback (rendered a little at a time) and offline rendering.
 */

/** Length of a frame. Long enough for low notes, short enough not to smear beats. */
const FRAME_SECONDS = 0.04;
/** How far a frame may be moved from its ideal position, in source time. */
const SEARCH_SECONDS = 0.008;
/**
 * Penalty on the normalised similarity (-1..1) of a candidate at the edge
 * of the search range, falling off quadratically towards its centre. Used
 * by the coarse search only, not by the refinement around its result.
 * Without it, the best match tends to be the natural continuation itself,
 * which lies ahead of the ideal position when slowing down and behind it
 * when speeding up: the output would run constantly early or late by up to
 * the search range.
 */
const CENTRE_WEIGHT = 0.5;
/** Sample rate the coarse search runs at (approximately). */
const COARSE_RATE = 11_025;
/** Keeps the normalised similarity finite on silence. */
const ENERGY_FLOOR = 1e-12;

/** The decimation of the coarse search for a source at `sampleRate`: every this many samples are one. */
export function analysisFactor(sampleRate: number): number {
  return Math.max(1, Math.round(sampleRate / COARSE_RATE));
}

/** Audio to read from: one array per channel, all of the same length. */
export interface PcmSource {
  readonly channels: readonly Float32Array[];
  readonly sampleRate: number;
}

/** The mono, decimated copy of a source the coarse search runs on. */
interface Analysis {
  readonly channels: readonly Float32Array[];
  readonly factor: number;
  readonly signal: Float32Array;
}

const analyses = new WeakMap<Float32Array, Analysis>();

/** Mean of the channels and of each run of `factor` samples (a crude low-pass). */
function analysisOf(source: PcmSource, factor: number): Analysis {
  const { channels } = source;
  const key = channels[0];
  if (key === undefined) return { channels, factor, signal: new Float32Array(0) };
  // Keyed by the first channel's array; valid only for the very same arrays.
  const cached = analyses.get(key);
  if (
    cached !== undefined &&
    cached.factor === factor &&
    cached.channels.length === channels.length &&
    cached.channels.every((channel, c) => channel === channels[c])
  ) {
    return cached;
  }

  const length = Math.ceil(key.length / factor);
  const signal = new Float32Array(length);
  const scale = 1 / (factor * source.channels.length);
  for (const channel of source.channels) {
    for (let i = 0; i < channel.length; i++) signal[(i / factor) | 0]! += channel[i]!;
  }
  for (let i = 0; i < length; i++) signal[i]! *= scale;
  const analysis = { channels: [...channels], factor, signal };
  analyses.set(key, analysis);
  return analysis;
}

/** Periodic Hann window: copies of it overlapped by half sum to exactly 1. */
function hann(length: number): Float32Array {
  const window = new Float32Array(length);
  for (let n = 0; n < length; n++) window[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / length);
  return window;
}

/**
 * A stream of the source at another tempo. `tempo` is source frames per
 * output frame: 1.5 plays it in two thirds of the time, at the same pitch.
 *
 * After `seek(position)`, output frame j of the stream corresponds to source
 * frame `position + j x tempo`. Reading past the end of the source gives
 * silence.
 */
export class TempoStretcher {
  private channels: readonly Float32Array[];
  private sourceLength: number;
  private readonly tempo: number;
  private readonly frame: number;
  private readonly hop: number;
  private readonly search: number;
  private readonly window: Float32Array;
  private analysis: Analysis;

  /** Frames being overlapped, per channel; `frame` samples from the next output position. */
  private readonly overlap: Float32Array[];
  /** Index of the next frame to add. Frame k starts at output `(k - 1) x hop`. */
  private nextFrame = 0;
  /** Source position of the stream's output frame 0. */
  private origin = 0;
  /** Where the previous frame was read from in the source. */
  private previousStart = 0;
  /** Samples of `overlap` that are complete and not read yet. */
  private ready = 0;
  /** Position of the first of them in `overlap`. */
  private readyAt = 0;

  constructor(source: PcmSource, tempo: number) {
    if (!(tempo > 0) || !Number.isFinite(tempo)) throw new RangeError(`Invalid tempo: ${tempo}`);
    this.channels = source.channels;
    this.sourceLength = source.channels[0]?.length ?? 0;
    this.tempo = tempo;
    this.hop = Math.max(1, Math.round((source.sampleRate * FRAME_SECONDS) / 2));
    this.frame = 2 * this.hop;
    this.search = Math.round(source.sampleRate * SEARCH_SECONDS);
    this.window = hann(this.frame);
    this.analysis = analysisOf(source, analysisFactor(source.sampleRate));
    this.overlap = source.channels.map(() => new Float32Array(this.frame));
    this.seek(0);
  }

  /**
   * Goes on reading from `source`, which holds the same audio as the array being read but starts
   * `delta` frames later (`delta` a multiple of `analysisFactor`, so that the coarse search
   * sees the same samples): the stream goes on as if it had never changed, no frame of it moves.
   * The new array must hold what the next frames read.
   */
  rebase(source: PcmSource, delta: number): void {
    this.channels = source.channels;
    this.sourceLength = source.channels[0]?.length ?? 0;
    this.analysis = analysisOf(source, this.analysis.factor);
    this.origin -= delta;
    this.previousStart -= delta;
  }

  /** Restarts the stream so that its next output frame is source frame `position`. */
  seek(position: number): void {
    this.origin = position;
    for (const channel of this.overlap) channel.fill(0);
    this.nextFrame = 0;
    this.ready = 0;
    this.readyAt = 0;
    // Frame 0 starts one hop before the output and only fades frame 1 in;
    // its first half is never output.
    this.addFrame();
    this.ready = 0;
  }

  /**
   * Writes the next `count` output frames to `out` (one array per channel,
   * as many as the source has) from index `offset`.
   */
  read(out: readonly Float32Array[], offset: number, count: number): void {
    let written = 0;
    while (written < count) {
      if (this.ready === 0) this.addFrame();
      const n = Math.min(this.ready, count - written);
      for (let c = 0; c < out.length; c++) {
        out[c]!.set(this.overlap[c]!.subarray(this.readyAt, this.readyAt + n), offset + written);
      }
      this.readyAt += n;
      this.ready -= n;
      written += n;
    }
  }

  /** Overlaps the next frame and makes the next `hop` output samples ready. */
  private addFrame(): void {
    const { frame, hop } = this;
    // Shift out what has been read.
    for (const channel of this.overlap) {
      channel.copyWithin(0, hop);
      channel.fill(0, frame - hop);
    }
    const k = this.nextFrame++;
    // The window peaks `hop` into the frame, at output `k x hop`.
    const ideal = Math.round(this.origin + k * hop * this.tempo - hop);
    const start = k === 0 ? ideal : this.bestStart(ideal, this.previousStart + hop);
    this.previousStart = start;

    const from = Math.max(0, -start);
    const to = Math.min(frame, this.sourceLength - start);
    for (let c = 0; c < this.channels.length; c++) {
      const source = this.channels[c]!;
      const target = this.overlap[c]!;
      for (let n = from; n < to; n++) target[n]! += this.window[n]! * source[start + n]!;
    }
    this.ready = hop;
    this.readyAt = 0;
  }

  /**
   * The start within `search` of `ideal` whose next `hop` samples are most
   * like the `hop` samples at `continuation`.
   */
  private bestStart(ideal: number, continuation: number): number {
    const { factor, signal } = this.analysis;
    const length = Math.max(1, Math.floor(this.hop / factor));
    const target = Math.round(continuation / factor);
    const centre = Math.round(ideal / factor);
    const reach = Math.ceil(this.search / factor);
    const coarse = bestMatch(
      (i) => sampleAt(signal, i),
      target,
      centre,
      reach,
      length,
      CENTRE_WEIGHT,
    );
    if (factor === 1) return coarse;
    return bestMatch(
      (i) => this.monoAt(i),
      continuation,
      Math.min(ideal + this.search, Math.max(ideal - this.search, coarse * factor)),
      factor,
      this.hop,
    );
  }

  private monoAt(index: number): number {
    if (index < 0 || index >= this.sourceLength) return 0;
    let sum = 0;
    for (const channel of this.channels) sum += channel[index]!;
    return sum;
  }
}

function sampleAt(signal: Float32Array, index: number): number {
  return index >= 0 && index < signal.length ? signal[index]! : 0;
}

/**
 * The start within `reach` of `centre` whose `length` samples correlate best
 * with the `length` samples at `target`, normalised by the candidate's
 * energy. Ties go to the candidate nearest `centre`.
 */
function bestMatch(
  sample: (index: number) => number,
  target: number,
  centre: number,
  reach: number,
  length: number,
  centreWeight = 0,
): number {
  const first = centre - reach;
  const span = 2 * reach + length;
  const values = new Float64Array(span);
  for (let i = 0; i < span; i++) values[i] = sample(first + i);
  const wanted = new Float64Array(length);
  let wantedEnergy = 0;
  for (let i = 0; i < length; i++) {
    wanted[i] = sample(target + i);
    wantedEnergy += wanted[i]! * wanted[i]!;
  }
  const norm = Math.sqrt(wantedEnergy + ENERGY_FLOOR);

  let energy = 0;
  for (let i = 0; i < length; i++) energy += values[i]! * values[i]!;
  let best = centre;
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let offset = 0; offset <= 2 * reach; offset++) {
    if (offset > 0) {
      const leaving = values[offset - 1]!;
      const entering = values[offset + length - 1]!;
      energy += entering * entering - leaving * leaving;
    }
    let dot = 0;
    for (let i = 0; i < length; i++) dot += values[offset + i]! * wanted[i]!;
    const distance = Math.abs(offset - reach);
    const score =
      dot / Math.sqrt(Math.max(energy, 0) + ENERGY_FLOOR) / norm -
      (reach > 0 ? centreWeight * (distance / reach) ** 2 : 0);
    const tolerance = 1e-9 * Math.abs(bestScore);
    if (
      score > bestScore + tolerance ||
      (score >= bestScore - tolerance && distance < bestDistance)
    ) {
      best = first + offset;
      bestScore = score;
      bestDistance = distance;
    }
  }
  return best;
}
