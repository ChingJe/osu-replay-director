/**
 * Mixing a sound of more than two channels down to a stereo pair (ITU-R BS.775: the front pair
 * as it is, the centre and each surround channel at 1/sqrt(2) to its side, the low-frequency
 * channel left out), for the channel orders files of 3 to 8 channels have: front left, front
 * right, centre, low frequency, back left, back right, side left, side right (a 3 or 4 channel
 * file has no low frequency channel: front pair, then centre or back pair).
 */

const HALF_POWER = Math.SQRT1_2;

/** For a count of channels: which channel is the centre, and the surrounds of the left and right sides; -1 for none. */
interface Layout {
  readonly centre: number;
  readonly left: readonly number[];
  readonly right: readonly number[];
}

const LAYOUTS: Readonly<Record<number, Layout>> = {
  3: { centre: 2, left: [], right: [] },
  4: { centre: -1, left: [2], right: [3] },
  5: { centre: 2, left: [3], right: [4] },
  6: { centre: 2, left: [4], right: [5] },
  7: { centre: 2, left: [4, 6], right: [5, 7] },
  8: { centre: 2, left: [4, 6], right: [5, 7] },
};

/** Where the channel values of a sound are read from: sample `index` of `channel`. */
export interface ChannelSamples {
  sample(channel: number, index: number): number;
}

/**
 * The left and right of frame `index` of `source`, a sound of `count` channels; mono is on both
 * sides, stereo as it is. (A source and an index, not a callback: this is called for every frame.)
 */
export function downmixFrame(
  source: ChannelSamples,
  index: number,
  count: number,
  out: [number, number],
): void {
  if (count === 1) {
    out[0] = out[1] = source.sample(0, index);
    return;
  }
  let left = source.sample(0, index);
  let right = source.sample(1, index);
  const layout = count > 2 ? (LAYOUTS[Math.min(count, 8)] ?? LAYOUTS[8]!) : null;
  if (layout !== null) {
    if (layout.centre >= 0) {
      const centre = source.sample(layout.centre, index) * HALF_POWER;
      left += centre;
      right += centre;
    }
    for (const channel of layout.left)
      if (channel < count) left += source.sample(channel, index) * HALF_POWER;
    for (const channel of layout.right)
      if (channel < count) right += source.sample(channel, index) * HALF_POWER;
  }
  out[0] = left;
  out[1] = right;
}

/** `channels` (planar, all one length) as a stereo pair; a pair as it is, mono on both sides. */
export function downmixed(
  channels: readonly Float32Array[],
): readonly [Float32Array, Float32Array] | null {
  const first = channels[0];
  if (first === undefined) return null;
  if (channels.length <= 2) return [first, channels[1] ?? first];
  const left = new Float32Array(first.length);
  const right = new Float32Array(first.length);
  const frame: [number, number] = [0, 0];
  const source: ChannelSamples = { sample: (c, i) => channels[c]![i]! };
  for (let i = 0; i < first.length; i++) {
    downmixFrame(source, i, channels.length, frame);
    left[i] = frame[0];
    right[i] = frame[1];
  }
  return [left, right];
}
