/**
 * Draws the waveform of an audio clip on a canvas: a mirrored shape of the loudest sample under
 * each pixel column, scaled as the clip will sound (its gain, its fades and its volume line), so
 * that the picture shows what is heard. `waveColumns` is the arithmetic, kept apart from the
 * canvas; `drawWave` fills it in.
 */

import { dbToGain, fadeFactor, lineDbAt } from '../audio-model.ts';
import type { Point } from '../audio-model.ts';
import { columnPeaks } from './peaks.ts';
import type { WavePeaks } from './wave-store.ts';

/** What the arithmetic needs of a clip and of the columns drawn. */
export interface WaveSpec {
  readonly wave: WavePeaks;
  /** The pixel columns drawn: the first is `fromPx` px from the clip's start; `pxPerMs` is the zoom. */
  readonly fromPx: number;
  readonly columns: number;
  readonly pxPerMs: number;
  /** The clip's length, ms. */
  readonly length: number;
  /** The source time at `rel` ms from the clip's start (the clip's `inPoint` and its rate). */
  readonly sourceAt: (rel: number) => number;
  /** The length of the sound, ms, when the clip loops it (its time wraps there); 0 when it plays once. */
  readonly period?: number;
  readonly gainDb: number;
  readonly fadeIn: number;
  readonly fadeOut: number;
  readonly points: readonly Point[];
  /** The ms from the clip's start of a point's time (for the line). */
  readonly relOf: (at: number) => number;
}

/** The height of each column, 0–1 of the half height (the shape is mirrored about the middle). */
export function waveColumns(spec: WaveSpec): Float32Array {
  const { wave, fromPx, pxPerMs, length } = spec;
  const relAt = (column: number): number => (fromPx + column) / pxPerMs;
  const peaks = columnPeaks(
    wave.peaks,
    wave.binMs,
    spec.columns,
    (column) => spec.sourceAt(relAt(column)),
    spec.period ?? 0,
  );
  // The line is straight in dB between points; the points' times are in the clip's own time here.
  const line = spec.points.map((point) => ({ ...point, at: spec.relOf(point.at) }));
  for (let column = 0; column < peaks.length; column++) {
    const rel = relAt(column);
    const middle = Math.min(length, Math.max(0, rel + 0.5 / pxPerMs));
    const gain = dbToGain(spec.gainDb + lineDbAt(line, middle));
    peaks[column] = Math.min(
      1,
      peaks[column]! * gain * fadeFactor(middle, length, spec.fadeIn, spec.fadeOut),
    );
  }
  return peaks;
}

/** Draws `heights` (see {@link waveColumns}) on `canvas`, in `color`, mirrored about the middle. */
export function drawWave(canvas: HTMLCanvasElement, heights: Float32Array, color: string): void {
  canvas.width = heights.length;
  const context = canvas.getContext('2d');
  if (context === null) return;
  const { height } = canvas;
  const middle = height / 2;
  context.clearRect(0, 0, canvas.width, height);
  context.fillStyle = color;
  for (let column = 0; column < heights.length; column++) {
    const half = Math.max(0.5, heights[column]! * (middle - 1));
    context.fillRect(column, middle - half, 1, half * 2);
  }
}
