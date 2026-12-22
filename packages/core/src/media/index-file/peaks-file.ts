/**
 * The waveform peaks of a sound track of a media file, kept in the cache a window at a time
 * (`<cache>/media-peaks/<key>-<track>.peaks`), so that opening a project again does not decode
 * the sound again. Each window of the track (`SOUND_WINDOW_FRAMES` samples) has
 * {@link PEAKS_PER_WINDOW} peaks, the loudest absolute sample of each run of 512 samples over all
 * channels, and a flag that says whether its peaks were written.
 *
 * The file is little-endian: the number `0x5044524f`, the version (2), the peaks of a window, the
 * number of windows, the track's sample rate, then one byte for each window (0: not written, 1:
 * written; the bytes are padded to a multiple of four), then the peaks of each window as 32-bit
 * floats. The size is fixed by the number of windows, so a window is written in place.
 */

import { SOUND_WINDOW_FRAMES } from './window-size.ts';

export const PEAKS_PER_WINDOW = 1024;

/** The samples each peak covers. */
export const PEAK_FRAMES = SOUND_WINDOW_FRAMES / PEAKS_PER_WINDOW;

const MAGIC = 0x5044524f;
const VERSION = 2;
const HEAD_BYTES = 20;

/** The most windows a file may have (12 hours at 48 kHz is 3,955). */
export const MAX_PEAK_WINDOWS = 8192;

/** Where the written flag of window `window` is in the file. */
export function flagAt(window: number): number {
  return HEAD_BYTES + window;
}

/** Where the peaks of window `window` are in a file of `windows` windows. */
export function peaksAt(windows: number, window: number): number {
  return HEAD_BYTES + Math.ceil(windows / 4) * 4 + window * PEAKS_PER_WINDOW * 4;
}

/** The start of the file of a track of `windows` windows at `sampleRate`: a file that starts otherwise is not of this version, or of the track as it was. */
export function peaksHead(windows: number, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(HEAD_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, VERSION, true);
  view.setUint32(8, PEAKS_PER_WINDOW, true);
  view.setUint32(12, windows, true);
  view.setUint32(16, sampleRate, true);
  return bytes;
}

/** A new file for a track of `windows` windows at `sampleRate`, with no window written. */
export function emptyPeaksFile(windows: number, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(peaksAt(windows, windows));
  bytes.set(peaksHead(windows, sampleRate));
  return bytes;
}

/** What a file holds: the windows written, by number, and their peaks (all windows' space). */
export interface PeaksFile {
  readonly sampleRate: number;
  readonly windows: number;
  readonly written: Uint8Array;
  /** The peaks of window `w` are `peaks.subarray(w * PEAKS_PER_WINDOW, (w + 1) * PEAKS_PER_WINDOW)`. */
  readonly peaks: Float32Array;
}

/** The file in `bytes`; null when it is not one of this version or is cut. */
export function parsePeaksFile(bytes: Uint8Array): PeaksFile | null {
  if (bytes.length < HEAD_BYTES) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC || view.getUint32(4, true) !== VERSION) return null;
  if (view.getUint32(8, true) !== PEAKS_PER_WINDOW) return null;
  const windows = view.getUint32(12, true);
  if (windows > MAX_PEAK_WINDOWS || bytes.length !== peaksAt(windows, windows)) return null;
  const peaks = new Float32Array(windows * PEAKS_PER_WINDOW);
  const at = peaksAt(windows, 0);
  for (let i = 0; i < peaks.length; i++) peaks[i] = view.getFloat32(at + i * 4, true);
  return {
    sampleRate: view.getUint32(16, true),
    windows,
    written: bytes.slice(HEAD_BYTES, HEAD_BYTES + windows),
    peaks,
  };
}

/** The bytes of window `window`'s peaks as the file holds them. */
export function peaksBytes(peaks: Float32Array): Uint8Array {
  const bytes = new Uint8Array(peaks.length * 4);
  const view = new DataView(bytes.buffer);
  for (const [i, peak] of peaks.entries()) view.setFloat32(i * 4, peak, true);
  return bytes;
}

/**
 * The peaks of the samples `channels` hold for a window: the loudest absolute sample of each run
 * of {@link PEAK_FRAMES}, over all channels; the runs past the end are 0.
 */
export function windowPeaks(channels: readonly Float32Array[]): Float32Array {
  const peaks = new Float32Array(PEAKS_PER_WINDOW);
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      const sample = Math.abs(channel[i]!);
      const bin = Math.floor(i / PEAK_FRAMES);
      if (sample > peaks[bin]!) peaks[bin] = sample;
    }
  }
  return peaks;
}
