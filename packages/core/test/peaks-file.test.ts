import { describe, expect, it } from 'vitest';
import {
  PEAKS_PER_WINDOW,
  PEAK_FRAMES,
  emptyPeaksFile,
  flagAt,
  parsePeaksFile,
  peaksAt,
  peaksBytes,
  windowPeaks,
} from '../src/media/index-file/peaks-file.ts';
import { SOUND_WINDOW_FRAMES } from '../src/media/index-file/window-size.ts';

describe('the peaks file of a sound track', () => {
  it('starts with no window written, and holds a window where it is written', () => {
    const bytes = emptyPeaksFile(5, 44100);
    expect(parsePeaksFile(bytes)).toMatchObject({ windows: 5, sampleRate: 44100 });
    expect([...parsePeaksFile(bytes)!.written]).toEqual([0, 0, 0, 0, 0]);
    const peaks = Float32Array.from({ length: PEAKS_PER_WINDOW }, (_, i) => i / PEAKS_PER_WINDOW);
    bytes.set(peaksBytes(peaks), peaksAt(5, 3));
    bytes[flagAt(3)] = 1;
    const file = parsePeaksFile(bytes)!;
    expect([...file.written]).toEqual([0, 0, 0, 1, 0]);
    expect([...file.peaks.subarray(3 * PEAKS_PER_WINDOW, 4 * PEAKS_PER_WINDOW)]).toEqual([
      ...peaks,
    ]);
    expect(file.peaks[0]).toBe(0);
  });

  it('is refused when it is not one of this version, or is cut', () => {
    const bytes = emptyPeaksFile(2, 48000);
    expect(parsePeaksFile(bytes.subarray(0, bytes.length - 1))).toBeNull();
    const other = bytes.slice();
    other[4] = 9;
    expect(parsePeaksFile(other)).toBeNull();
    expect(parsePeaksFile(new Uint8Array(4))).toBeNull();
    for (const version of [1, 2]) {
      const older = bytes.slice();
      new DataView(older.buffer).setUint32(4, version, true);
      expect(parsePeaksFile(older), `version ${version}`).toBeNull();
    }
  });

  it('reduces a window to the loudest sample of each run, over all channels', () => {
    const left = new Float32Array(SOUND_WINDOW_FRAMES);
    const right = new Float32Array(SOUND_WINDOW_FRAMES);
    left[10] = -0.5;
    right[PEAK_FRAMES + 3] = 0.75;
    left[PEAK_FRAMES * 2 - 1] = 0.25;
    const peaks = windowPeaks([left, right]);
    expect(peaks).toHaveLength(PEAKS_PER_WINDOW);
    expect([peaks[0], peaks[1], peaks[2]]).toEqual([0.5, 0.75, 0]);
    // The last window is shorter: the runs past its end are 0.
    const short = windowPeaks([new Float32Array(PEAK_FRAMES * 3 + 5).fill(0.1)]);
    expect(short[3]).toBeCloseTo(0.1);
    expect(short[4]).toBe(0);
  });
});
