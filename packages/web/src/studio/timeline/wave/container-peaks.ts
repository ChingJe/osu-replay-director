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
  /** The `PEAKS_PER_WINDOW` peaks of window `w`; null when it has no sound; throws when it cannot be read. */
  peaksOf(w: number): Promise<Float32Array | null>;
  close(): void;
}

/**
 * Opens sound track `stream` of the file `sha256`: its windows are read from the cache folder where
 * it has them, decoded and saved otherwise. Null when the file has no such sound that can be
 * decoded; throws when it cannot be read now.
 */
export async function openTrack(sha256: string, stream: number): Promise<OpenTrack | null> {
  const file = await MediaFile.open(sha256);
  if (file === null) throw new Error('The file is not in the library.');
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

/** How long what could not be read is left before it is read again, ms. */
const RETRY_MS = 5000;

/**
 * The peaks of one sound track, for every clip that shows a part of it: one array for the whole
 * track, whose windows are made once, when a clip first shows them. A clip whose edge is dragged
 * is answered at once with what there is, and the windows it is missing are added. A window that
 * cannot be read keeps none of the others from being made; it, or a file that cannot be opened, is
 * read again when a clip that shows it is drawn some seconds later.
 */
export class TrackPeaks implements WaveParts {
  private readonly open: () => Promise<OpenTrack | null>;
  private readonly now: () => number;
  /** What the track is, once it was opened. */
  private track: Pick<OpenTrack, 'rate' | 'windows' | 'durationMs'> | null = null;
  /** The peaks as they are given: another object each time windows were added. */
  private wave: WavePeaks | null = null;
  /** The windows made (1), also those that turned out to have no sound that can be decoded. */
  private made = new Uint8Array(0);
  /** When each window that could not be read was last tried. */
  private readonly unread = new Map<number, number>();
  /** When opening the file last failed, before the track was known; null when it did not. */
  private unopened: number | null = null;
  /** By the windows to read (by the part itself before the track is known): asked for once. */
  private readonly asked = new Map<string, Asked>();
  private running = false;
  /** The file has no such sound that can be decoded: it is not opened again. */
  private silent = false;
  private closed = false;

  constructor(open: () => Promise<OpenTrack | null>, now: () => number = () => performance.now()) {
    this.open = open;
    this.now = now;
  }

  ask(shown: ShownRange, onReady: () => void): WaveAnswer {
    if (this.silent) return 'failed';
    const wanted = this.windowsOf(shown);
    if (wanted === null) {
      if (this.isDue(this.unopened)) this.want(JSON.stringify(shown), shown, onReady);
      return this.unopened === null ? null : 'failed';
    }
    const missing = wanted.filter((w) => this.made[w] !== 1);
    if (missing.length === 0) return this.wave;
    const due = this.dueOf(shown);
    if (due.length > 0) this.want(due.join(), shown, onReady);
    if (missing.length < wanted.length && this.wave !== null) {
      return { ...this.wave, partial: true };
    }
    return missing.every((w) => this.unread.has(w)) ? 'failed' : null;
  }

  close(): void {
    this.closed = true;
    this.asked.clear();
  }

  private want(key: string, shown: ShownRange, onReady: () => void): void {
    if (!this.asked.has(key)) this.asked.set(key, { shown, onReady });
    void this.run();
  }

  /** Whether what failed at `failedAt` (null: it did not) may be read now. */
  private isDue(failedAt: number | null): boolean {
    return failedAt === null || this.now() - failedAt >= RETRY_MS;
  }

  private windowsOf(shown: ShownRange): number[] | null {
    if (this.track === null) return null;
    const { rate, windows, durationMs } = this.track;
    return shownWindows(shown, rate, windows, durationMs);
  }

  /** The windows of `shown` that are to be read now. */
  private dueOf(shown: ShownRange): number[] {
    return (this.windowsOf(shown) ?? []).filter(
      (w) => this.made[w] !== 1 && this.isDue(this.unread.get(w) ?? null),
    );
  }

  /** Makes what was asked for, the smallest part first, with the file open once. */
  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    let track: OpenTrack | null = null;
    try {
      track = await this.open();
      if (this.closed) return;
      if (track === null) {
        this.silent = true;
        this.tellAll();
      } else await this.fill(track);
    } catch (error) {
      console.warn('The file of a waveform cannot be opened:', error);
      if (!this.closed) this.notOpened();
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
    let warned = false;
    while (this.asked.size > 0) {
      const parts = [...this.asked].map(([key, part]) => ({
        key,
        part,
        due: this.dueOf(part.shown),
      }));
      const next = parts.reduce((a, b) => (b.due.length < a.due.length ? b : a));
      // A window that failed again is no news: its clips are drawn as they were.
      let news = next.due.length === 0;
      for (const w of next.due) {
        try {
          const made = await track.peaksOf(w);
          if (this.closed) return;
          if (made !== null) peaks.set(made, w * PEAKS_PER_WINDOW);
          this.made[w] = 1;
          this.unread.delete(w);
          news = true;
        } catch (error) {
          if (this.closed) return;
          if (!warned) console.warn('A part of a sound track cannot be read:', error);
          warned = true;
          news ||= !this.unread.has(w);
          this.unread.set(w, this.now());
        }
      }
      this.wave = { binMs, durationMs, peaks };
      this.asked.delete(next.key);
      if (news) next.part.onReady();
    }
  }

  /** The file could not be opened: what was asked for is read again later. */
  private notOpened(): void {
    const at = this.now();
    let news = false;
    if (this.track === null) {
      news = this.unopened === null;
      this.unopened = at;
    }
    for (const { shown } of this.asked.values()) {
      for (const w of this.dueOf(shown)) {
        news ||= !this.unread.has(w);
        this.unread.set(w, at);
      }
    }
    if (news) this.tellAll();
    else this.asked.clear();
  }

  private tellAll(): void {
    const told = [...this.asked.values()];
    this.asked.clear();
    for (const { onReady } of told) onReady();
  }
}
