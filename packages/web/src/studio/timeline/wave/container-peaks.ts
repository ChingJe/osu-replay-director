/**
 * The waveform of a sound track of a media file (a video, and later MOV, MKV and M4A files), made
 * a window at a time (`sound-windows.ts`): a window's samples are reduced to `PEAKS_PER_WINDOW`
 * peaks and the peaks are kept in the cache folder (`media.savePeaks`; read back from
 * `ord://media-peaks/`), so that only the windows the timeline shows are decoded, and only once.
 * The peaks are those of the whole track on its clock, with 0 for the windows not made (they
 * are not drawn: no clip of the timeline shows them).
 */

import { PEAKS_PER_WINDOW, PEAK_FRAMES, parsePeaksFile, windowPeaks } from '@ord/core';
import type { PeaksFile } from '@ord/core';
import { call } from '../../../ipc.ts';
import { MediaFile } from '../../../render/media/media-file.ts';
import { WINDOW_FRAMES } from '../../../render/media/sparse-pcm.ts';
import { SoundWindows, soundProblem } from '../../../render/media/sound-windows.ts';
import type { WavePeaks } from './wave-store.ts';

/** The part of a file's time a clip shows: from its in point for its length, wrapping when it loops. */
export interface ShownRange {
  /** The sound track of the file, from 0. */
  readonly stream: number;
  readonly inPoint: number;
  readonly duration: number;
  readonly loop: boolean;
}

/** The peaks the cache folder keeps for a track of `key`; null when it has none (or they are unreadable). */
async function storedPeaks(key: string, stream: number): Promise<PeaksFile | null> {
  try {
    const response = await fetch(`ord://media-peaks/${key}/${stream}`);
    if (!response.ok) return null;
    return parsePeaksFile(new Uint8Array(await response.arrayBuffer()));
  } catch {
    return null;
  }
}

/** The numbers of the windows holding the file times `shown` shows, for a track at `rate` that has `windows` windows and a file `durationMs` long. */
export function shownWindows(
  shown: Omit<ShownRange, 'stream'>,
  rate: number,
  windows: number,
  durationMs: number,
): number[] {
  const spans: [number, number][] = [];
  const end = shown.inPoint + shown.duration;
  if (shown.loop && durationMs > 0 && end > durationMs) {
    spans.push([shown.inPoint, durationMs]);
    spans.push([0, Math.min(durationMs, end - durationMs)]);
    if (end - shown.inPoint >= durationMs) spans.splice(0, spans.length, [0, durationMs]);
  } else {
    spans.push([shown.inPoint, end]);
  }
  const found = new Set<number>();
  for (const [from, to] of spans) {
    const first = Math.max(0, Math.floor((from * rate) / 1000 / WINDOW_FRAMES));
    const last = Math.min(windows - 1, Math.floor((to * rate) / 1000 / WINDOW_FRAMES));
    for (let w = first; w <= last; w++) found.add(w);
  }
  return [...found].sort((a, b) => a - b);
}

/**
 * The peaks of sound track `shown.stream` of the file `sha256` for the windows `shown` needs, kept ones
 * read, the others decoded and saved; null when the file has no sound that can be decoded.
 */
export async function containerPeaks(sha256: string, shown: ShownRange): Promise<WavePeaks | null> {
  const file = await MediaFile.open(sha256);
  if (file === null) return null;
  // Closed at the end, so that the windows decoded for the peaks do not stay in the media memory.
  let windows: SoundWindows | null = null;
  try {
    const track = file.header.sounds[shown.stream];
    if (track === undefined || (await soundProblem(track)) !== null) return null;
    windows = new SoundWindows(file, shown.stream);
    const durationMs =
      file.header.video === null
        ? (windows.endFrame * 1000) / track.sampleRate
        : file.header.video.durationUs / 1000;
    const wanted = shownWindows(shown, track.sampleRate, windows.windows, durationMs);
    const stored = await storedPeaks(sha256, shown.stream);
    const kept = stored !== null && stored.windows === windows.windows ? stored : null;
    const peaks = new Float32Array(windows.windows * PEAKS_PER_WINDOW);
    for (const w of wanted) {
      if (kept !== null && kept.written[w] === 1) {
        peaks.set(
          kept.peaks.subarray(w * PEAKS_PER_WINDOW, (w + 1) * PEAKS_PER_WINDOW),
          w * PEAKS_PER_WINDOW,
        );
        continue;
      }
      const decoded = await windows.window(w);
      if (decoded === null) continue;
      const reduced = windowPeaks(decoded.channels);
      peaks.set(reduced, w * PEAKS_PER_WINDOW);
      // Kept for the next time; a cache that cannot be written only costs the decoding again.
      void call('media.savePeaks', {
        key: sha256,
        stream: shown.stream,
        window: w,
        peaks: reduced,
      }).catch(() => undefined);
    }
    return { binMs: (PEAK_FRAMES * 1000) / track.sampleRate, peaks, durationMs };
  } finally {
    windows?.close();
    file.close();
  }
}
