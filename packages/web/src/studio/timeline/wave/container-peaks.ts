/**
 * The waveform of a sound track of a media file (a video, and later MOV, MKV and M4A files), made
 * a window at a time (`sound-windows.ts`): a window's samples are reduced to `PEAKS_PER_WINDOW`
 * peaks and the peaks are kept in the cache folder (`media.savePeaks`; read back from
 * `ord://media-peaks/`), so that only the windows the timeline shows are decoded, and only once.
 * The peaks are those of the whole track on its clock, with 0 for the windows not made.
 */

import { PEAKS_PER_WINDOW, PEAK_FRAMES, parsePeaksFile, windowPeaks } from '@ord/core';
import type { PeaksFile } from '@ord/core';
import { call } from '../../../ipc.ts';
import { MediaFile } from '../../../render/media/media-file.ts';
import { WINDOW_FRAMES } from '../../../render/media/sparse-pcm.ts';
import { SoundWindows, soundProblem } from '../../../render/media/sound-windows.ts';
import type { ShownRange, WaveAnswer, WaveParts, WavePeaks } from './wave-store.ts';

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
  shown: ShownRange,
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

/** A sound track of a media file, open to have peaks made of its windows. */
export interface OpenTrack {
  /** The time of one peak, ms. */
  readonly binMs: number;
  /** The samples per second of the track, and how many windows it has. */
  readonly rate: number;
  readonly windows: number;
  /** How long the file is, ms: where a looping clip starts over. */
  readonly durationMs: number;
  /** The `PEAKS_PER_WINDOW` peaks of window `w`; null when it cannot be decoded. */
  peaksOf(w: number): Promise<Float32Array | null>;
  close(): void;
}

/**
 * Opens sound track `stream` of the file `sha256`: its windows are read from the cache folder where
 * it has them, decoded and saved otherwise. Null when the file has no such sound that can be
 * decoded.
 */
export async function openTrack(sha256: string, stream: number): Promise<OpenTrack | null> {
  const file = await MediaFile.open(sha256);
  if (file === null) return null;
  let windows: SoundWindows | null = null;
  // Closed by the caller, so that the windows decoded for the peaks do not stay in the media memory.
  const close = (): void => {
    windows?.close();
    file.close();
  };
  try {
    const track = file.header.sounds[stream];
    if (track === undefined || (await soundProblem(track)) !== null) {
      close();
      return null;
    }
    const opened = new SoundWindows(file, stream);
    windows = opened;
    const stored = await storedPeaks(sha256, stream);
    const kept = stored !== null && stored.windows === opened.windows ? stored : null;
    return {
      binMs: (PEAK_FRAMES * 1000) / track.sampleRate,
      rate: track.sampleRate,
      windows: opened.windows,
      durationMs:
        file.header.video === null
          ? (opened.endFrame * 1000) / track.sampleRate
          : file.header.video.durationUs / 1000,
      async peaksOf(w) {
        if (kept !== null && kept.written[w] === 1) {
          return kept.peaks.subarray(w * PEAKS_PER_WINDOW, (w + 1) * PEAKS_PER_WINDOW);
        }
        const decoded = await opened.window(w);
        if (decoded === null) return null;
        const peaks = windowPeaks(decoded.channels);
        // Kept for the next time; a cache that cannot be written only costs the decoding again.
        void call('media.savePeaks', { key: sha256, stream, window: w, peaks }).catch(
          () => undefined,
        );
        return peaks;
      },
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}

/** A part of the track that was asked for and is not made yet. */
interface Asked {
  readonly shown: ShownRange;
  readonly onReady: () => void;
}

/**
 * The peaks of one sound track, for every clip that shows a part of it: one array for the whole
 * track, whose windows are made once, when a clip first shows them. A clip whose edge is dragged
 * is answered at once with what there is, and the windows it is missing are added.
 */
export class TrackPeaks implements WaveParts {
  private readonly open: () => Promise<OpenTrack | null>;
  /** What the track is, once it was opened. */
  private track: Pick<OpenTrack, 'rate' | 'windows' | 'durationMs'> | null = null;
  /** The peaks as they are given: another object each time windows were added. */
  private wave: WavePeaks | null = null;
  /** The windows made (1), also those that turned out to have no sound that can be decoded. */
  private made = new Uint8Array(0);
  /** By the windows missing (by the part itself before the track is known): asked for once. */
  private readonly asked = new Map<string, Asked>();
  private running = false;
  private failed = false;
  private closed = false;

  constructor(open: () => Promise<OpenTrack | null>) {
    this.open = open;
  }

  ask(shown: ShownRange, onReady: () => void): WaveAnswer {
    if (this.failed) return 'failed';
    const wanted = this.windowsOf(shown);
    const missing = wanted?.filter((w) => this.made[w] !== 1) ?? null;
    if (missing?.length === 0) return this.wave;
    const key = missing?.join() ?? JSON.stringify(shown);
    if (!this.asked.has(key)) this.asked.set(key, { shown, onReady });
    void this.run();
    const some = wanted !== null && missing !== null && missing.length < wanted.length;
    return some && this.wave !== null ? { ...this.wave, partial: true } : null;
  }

  close(): void {
    this.closed = true;
    this.asked.clear();
  }

  private windowsOf(shown: ShownRange): number[] | null {
    if (this.track === null) return null;
    const { rate, windows, durationMs } = this.track;
    return shownWindows(shown, rate, windows, durationMs);
  }

  private missingOf(shown: ShownRange): number[] {
    return this.windowsOf(shown)?.filter((w) => this.made[w] !== 1) ?? [];
  }

  /** Makes what was asked for, the smallest part first, with the file open once. */
  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const before = this.madeCount();
    let track: OpenTrack | null = null;
    try {
      track = await this.open();
      if (this.closed) return;
      if (track === null) this.fail(false);
      else await this.fill(track);
    } catch (error) {
      console.warn('The waveform of a sound track cannot be made:', error);
      if (!this.closed) this.fail(this.madeCount() > before);
    } finally {
      track?.close();
      this.running = false;
    }
    // Asked for while the file was being closed.
    if (this.asked.size > 0) void this.run();
  }

  private async fill(track: OpenTrack): Promise<void> {
    this.track ??= { rate: track.rate, windows: track.windows, durationMs: track.durationMs };
    const { binMs, durationMs } = track;
    if (this.wave === null) {
      const peaks = new Float32Array(track.windows * PEAKS_PER_WINDOW);
      this.made = new Uint8Array(track.windows);
      this.wave = { binMs, durationMs, peaks };
    }
    const { peaks } = this.wave;
    while (this.asked.size > 0) {
      const parts = [...this.asked].map(([key, part]) => ({
        key,
        part,
        missing: this.missingOf(part.shown),
      }));
      const next = parts.reduce((a, b) => (b.missing.length < a.missing.length ? b : a));
      for (const w of next.missing) {
        const made = await track.peaksOf(w);
        if (this.closed) return;
        if (made !== null) peaks.set(made, w * PEAKS_PER_WINDOW);
        this.made[w] = 1;
      }
      this.wave = { binMs, durationMs, peaks };
      this.asked.delete(next.key);
      next.part.onReady();
    }
  }

  private madeCount(): number {
    return this.made.reduce((sum, one) => sum + one, 0);
  }

  /**
   * What was asked for could not be made: a track with no peaks at all has no waveform. Else what
   * there is stays, and the windows missing are asked for again when their clip is next drawn; it
   * is drawn at once only when some were `added`, so that a file that cannot be read is not asked
   * over and over.
   */
  private fail(added: boolean): void {
    const told = [...this.asked.values()];
    this.asked.clear();
    this.failed = !this.made.includes(1);
    if (this.failed || added) for (const { onReady } of told) onReady();
  }
}
