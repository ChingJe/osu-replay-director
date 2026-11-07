/**
 * Level metering for the mix renderer: the peak of what each audio track sounds and of the whole
 * mix, per block of frames. The tracks' sums are added up beside the renderer's own, never into
 * it, so the mix is the same samples whether it is metered or not.
 */

/** Frames per peak. */
export const METER_BLOCK = 1024;

/** The peaks of one rendered stretch: element `k` covers frames `[k, k + 1) * METER_BLOCK` of it. */
export interface RenderLevels {
  /** The whole mix, after the plan's master curve. */
  readonly master: Float32Array;
  /** The sum of the cues of each audio track (by track id), peak of the louder channel. */
  readonly tracks: Readonly<Record<string, Float32Array>>;
}

type Stereo = readonly [Float32Array, Float32Array];

/** The sums a metered render collects: one stereo buffer per track, zero at the start of a block. */
export class TrackBuses {
  private readonly buses = new Map<string, Stereo>();
  private readonly size: number;

  constructor(size: number) {
    this.size = size;
  }

  /** The buffer of `track` for this block; null for a cue that belongs to none. */
  of(track: string | undefined): Stereo | null {
    if (track === undefined) return null;
    let bus = this.buses.get(track);
    if (bus === undefined) {
      bus = [new Float32Array(this.size), new Float32Array(this.size)];
      this.buses.set(track, bus);
    }
    return bus;
  }

  /** The peaks of the tracks and of `out`. */
  levels(out: Stereo): RenderLevels {
    const tracks: Record<string, Float32Array> = {};
    for (const [track, bus] of this.buses) tracks[track] = peaksOf(bus, this.size);
    return { master: peaksOf(out, this.size), tracks };
  }
}

/** The peak (largest magnitude of either channel) of each block of `size` frames. */
export function peaksOf(channels: Stereo, size: number): Float32Array {
  const peaks = new Float32Array(Math.ceil(size / METER_BLOCK));
  for (let k = 0; k < peaks.length; k++) {
    const to = Math.min(size, (k + 1) * METER_BLOCK);
    let peak = 0;
    for (let i = k * METER_BLOCK; i < to; i++) {
      peak = Math.max(peak, Math.abs(channels[0][i]!), Math.abs(channels[1][i]!));
    }
    peaks[k] = peak;
  }
  return peaks;
}
