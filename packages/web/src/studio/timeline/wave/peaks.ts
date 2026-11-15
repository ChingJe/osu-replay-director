/**
 * The peaks of a sound as the timeline draws its waveform: the loudest sample in each short bin
 * of the file (a bin is `WAVE_BIN_MS` ms of the source), and the loudest of those under each
 * pixel column of a clip. Pure functions of their input, so the same sound always gives the same
 * picture; the reduction of a whole file runs in a worker (`wave-worker.ts`).
 */

/** The length of a bin of peaks, ms of the source. */
export const WAVE_BIN_MS = 10;

/**
 * The loudest absolute sample of each bin of `binMs` ms, over all channels (0–1 for a sound that
 * does not clip). The last bin may be shorter; a sound without samples has no bins.
 */
export function reducePeaks(
  channels: readonly Float32Array[],
  sampleRate: number,
  binMs: number,
): Float32Array {
  const length = channels.reduce((most, channel) => Math.max(most, channel.length), 0);
  const perBin = (binMs * sampleRate) / 1000;
  const bins = Math.ceil(length / perBin);
  const peaks = new Float32Array(bins);
  for (const channel of channels) {
    for (let bin = 0; bin < bins; bin++) {
      const from = Math.floor(bin * perBin);
      const to = Math.min(channel.length, Math.floor((bin + 1) * perBin));
      let loudest = peaks[bin]!;
      for (let index = from; index < to; index++) {
        const sample = Math.abs(channel[index]!);
        if (sample > loudest) loudest = sample;
      }
      peaks[bin] = loudest;
    }
  }
  return peaks;
}

/** The loudest of the bins that source times [`from`, `to`) ms touch; 0 outside the sound. */
export function peakBetween(peaks: Float32Array, binMs: number, from: number, to: number): number {
  // Before the sound or after it: silence (not the edge bins held out).
  if (to <= 0 || from >= peaks.length * binMs) return 0;
  const first = Math.max(0, Math.floor(from / binMs));
  const last = Math.min(peaks.length - 1, Math.max(first, Math.ceil(to / binMs) - 1));
  let loudest = 0;
  for (let bin = first; bin <= last; bin++) loudest = Math.max(loudest, peaks[bin]!);
  return loudest;
}

/**
 * The peak under each of `columns` pixel columns: column `c` covers the source times
 * `sourceAt(c)` to `sourceAt(c + 1)` (a clip's source time at the video time under it, which
 * `sourceAt` knows how to find). With a `period` (a looping clip: the sound's length) the times
 * wrap, so the peaks of the sound repeat; a column that spans the turn takes the end and the start.
 */
export function columnPeaks(
  peaks: Float32Array,
  binMs: number,
  columns: number,
  sourceAt: (column: number) => number,
  period = 0,
): Float32Array {
  const result = new Float32Array(columns);
  for (let column = 0; column < columns; column++) {
    const a = sourceAt(column);
    const b = sourceAt(column + 1);
    const from = Math.min(a, b);
    const to = Math.max(a, b);
    if (!(period > 0)) {
      result[column] = peakBetween(peaks, binMs, from, to);
      continue;
    }
    const lap = Math.floor(from / period);
    const start = from - lap * period;
    const end = to - lap * period;
    result[column] =
      end <= period
        ? peakBetween(peaks, binMs, start, end)
        : Math.max(
            peakBetween(peaks, binMs, start, period),
            peakBetween(peaks, binMs, 0, Math.min(period, end - period)),
          );
  }
  return result;
}
