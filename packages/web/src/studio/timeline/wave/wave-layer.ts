/**
 * Draws the waveform canvases of the audio clips on the timeline's grid. A clip's canvas covers
 * only the part of the clip that is near the screen (a long clip at a high zoom would be far
 * wider than a canvas can be), so it is drawn again when the timeline is scrolled far enough. A
 * waveform that is not ready yet leaves its canvas empty and is drawn when it is.
 */

import { clipPlaces } from '@ord/core/edit';
import type { AudioClip, EditTimeline } from '@ord/core/edit';
import { pointTimeAt, relOfPoint } from '../audio-model.ts';
import type { Span } from '../regions.ts';
import { drawWave, waveColumns } from './wave-draw.ts';
import { waveSourceOf } from './wave-sources.ts';
import type { WaveEnvironment } from './wave-sources.ts';
import type { WaveformStore } from './wave-store.ts';

/** The height of a waveform canvas, px (the clip's strip). */
export const WAVE_HEIGHT = 38;

export class WaveLayer {
  private readonly store: WaveformStore;
  private readonly env: WaveEnvironment;
  private readonly onReady: () => void;

  constructor(store: WaveformStore, env: WaveEnvironment, onReady: () => void) {
    this.store = store;
    this.env = env;
    this.onReady = onReady;
  }

  /** Draws every waveform canvas of `grid`, for the video times `span` at `pxPerMs`. */
  draw(grid: HTMLElement, timeline: Readonly<EditTimeline>, pxPerMs: number, span: Span): void {
    const places = clipPlaces(timeline);
    for (const canvas of grid.querySelectorAll<HTMLCanvasElement>('canvas.tl-wave')) {
      const clip = places.get(canvas.dataset.waveClip!)?.clip as AudioClip | undefined;
      if (clip === undefined) continue;
      this.drawClip(canvas, clip, timeline.clockRate, pxPerMs, span);
    }
    grid.dataset.waveComputed = String(this.store.stats.computed);
    grid.dataset.waveHits = String(this.store.stats.hits);
    grid.dataset.waveWorkerJobs = String(this.store.stats.workerJobs);
  }

  private drawClip(
    canvas: HTMLCanvasElement,
    clip: Readonly<AudioClip>,
    clockRate: number,
    pxPerMs: number,
    span: Span,
  ): void {
    const length = Number(canvas.dataset.waveLength);
    const source = waveSourceOf(clip, this.env);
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
    canvas.height = WAVE_HEIGHT;
    canvas.style.left = `${from}px`;
    canvas.style.width = `${columns}px`;
    const heights = waveColumns({
      wave: answer,
      fromPx: from,
      columns,
      pxPerMs,
      length,
      sourceAt: (rel) => pointTimeAt(clip, rel, clockRate),
      gainDb: clip.gainDb,
      fadeIn: clip.fadeInMs,
      fadeOut: clip.fadeOutMs,
      points: clip.volume,
      relOf: (at) => relOfPoint(clip, at, clockRate),
    });
    drawWave(canvas, heights, getComputedStyle(canvas).color);
    canvas.dataset.wave = 'ready';
  }
}
