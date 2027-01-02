/**
 * Draws the waveform canvases of the audio clips on the timeline's grid. A clip's canvas covers
 * only the part of the clip that is near the screen (a long clip at a high zoom would be far
 * wider than a canvas can be), so it is drawn again when the timeline is scrolled far enough. A
 * waveform that is not ready yet leaves its canvas empty and is drawn when it is.
 */

import { clipPlaces } from '@ord/core/edit';
import type { AudioClip, EditTimeline } from '@ord/core/edit';
import { fileTimeAt, relOfPoint } from '../audio-model.ts';
import type { Span } from '../regions.ts';
import { drawWave, waveColumns } from './wave-draw.ts';
import { waveSourceOf } from './wave-sources.ts';
import type { WaveEnvironment } from './wave-sources.ts';
import type { WaveformStore } from './wave-store.ts';

/** The height of a waveform canvas, px (the clip's strip). */
export const WAVE_HEIGHT = 38;

export class WaveLayer {
  private readonly store: WaveformStore;
  private readonly songUrl: string | null;
  private readonly songOffsetMs: () => number;
  private readonly onReady: () => void;
  /** What each canvas was last drawn for, to leave it alone while that is still what it shows. */
  private readonly drawn = new WeakMap<HTMLCanvasElement, { answer: unknown; shown: string }>();

  constructor(
    store: WaveformStore,
    env: { songUrl: string | null; songOffsetMs: () => number },
    onReady: () => void,
  ) {
    this.store = store;
    this.songUrl = env.songUrl;
    this.songOffsetMs = env.songOffsetMs;
    this.onReady = onReady;
  }

  /**
   * Draws every waveform canvas of `grid`, for the video times `span` at `pxPerMs`. With `reuse`
   * (while a drag draws the timeline again at every move) a canvas that shows what it would be
   * drawn as is left as it is: only the clips the drag changes are drawn again.
   */
  draw(
    grid: HTMLElement,
    timeline: Readonly<EditTimeline>,
    pxPerMs: number,
    span: Span,
    reuse = false,
  ): void {
    const env: WaveEnvironment = { songUrl: this.songUrl };
    if (!reuse) {
      const used = timeline.audio.flatMap((track) =>
        track.clips.flatMap((clip) => waveSourceOf(clip, env)?.key ?? []),
      );
      this.store.keepOnly(new Set(used));
    }
    const canvases = grid.querySelectorAll<HTMLCanvasElement>('canvas.tl-wave');
    if (canvases.length === 0) return;
    const places = clipPlaces(timeline);
    for (const canvas of canvases) {
      const clip = places.get(canvas.dataset.waveClip!)?.clip as AudioClip | undefined;
      if (clip === undefined) continue;
      this.drawClip(canvas, clip, env, timeline.clockRate, pxPerMs, span, reuse);
    }
    grid.dataset.waveComputed = String(this.store.stats.computed);
    grid.dataset.waveHits = String(this.store.stats.hits);
    grid.dataset.waveWorkerJobs = String(this.store.stats.workerJobs);
  }

  private drawClip(
    canvas: HTMLCanvasElement,
    clip: Readonly<AudioClip>,
    env: WaveEnvironment,
    clockRate: number,
    pxPerMs: number,
    span: Span,
    reuse: boolean,
  ): void {
    const length = Number(canvas.dataset.waveLength);
    const source = waveSourceOf(clip, env);
    if (source === null) {
      canvas.dataset.wave = 'none';
      return;
    }
    const answer = this.store.get(source, this.onReady);
    if (answer === 'failed') {
      canvas.dataset.wave = 'none';
      return;
    }
    if (answer === null) {
      canvas.dataset.wave = 'loading';
      return;
    }
    // The part of the clip near the screen, in px from the clip's start.
    const from = Math.max(0, Math.floor((span.start - clip.start) * pxPerMs));
    const to = Math.min(Math.ceil(length * pxPerMs), Math.ceil((span.end - clip.start) * pxPerMs));
    const columns = Math.max(0, to - from);
    const colour = getComputedStyle(canvas).color;
    const songOffsetMs = this.songOffsetMs();
    const shown = JSON.stringify([
      clip,
      clockRate,
      songOffsetMs,
      pxPerMs,
      from,
      columns,
      length,
      colour,
    ]);
    const before = this.drawn.get(canvas);
    if (
      reuse &&
      canvas.dataset.wave === 'ready' &&
      before?.answer === answer &&
      before.shown === shown
    )
      return;
    canvas.height = WAVE_HEIGHT;
    canvas.style.left = `${from}px`;
    canvas.style.width = `${columns}px`;
    const heights = waveColumns({
      wave: answer,
      fromPx: from,
      columns,
      pxPerMs,
      length,
      sourceAt: (rel) => fileTimeAt(clip, rel, clockRate, songOffsetMs),
      // A looping clip starts the sound over where it ends, as the mix does: the same peaks again.
      period: clip.kind === 'media' && clip.loop ? answer.durationMs : 0,
      gainDb: clip.gainDb,
      fadeIn: clip.fadeInMs,
      fadeOut: clip.fadeOutMs,
      points: clip.volume,
      relOf: (at) => relOfPoint(clip, at, clockRate),
    });
    drawWave(canvas, heights, colour);
    this.drawn.set(canvas, { answer, shown });
    // A count for the end-to-end tests; test builds only.
    if (__ORD_TEST_HOOKS__) {
      canvas.dataset.waveDraws = String(Number(canvas.dataset.waveDraws ?? 0) + 1);
    }
    canvas.dataset.wave = answer.partial === true ? 'partial' : 'ready';
  }
}
