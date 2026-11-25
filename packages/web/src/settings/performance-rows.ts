/**
 * The rows of the Performance category: what this computer spends memory on for speed. Each is
 * one of a few steps (`performance-prefs.ts`), the default marked in the list.
 */

import {
  DEFAULT_PERFORMANCE_PREFS,
  FFMPEG_FRAMES_IN_FLIGHT_STEPS,
  FFMPEG_THREADS_STEPS,
  STUDIO_MEMORY_STEPS_MB,
} from '../prefs/performance-prefs.ts';
import type { PerformancePrefs } from '../prefs/performance-prefs.ts';
import { Select } from '../ui/select.ts';
import type { SettingsContext } from './settings-context.ts';

function setPerformance(ctx: SettingsContext, change: Partial<PerformancePrefs>): void {
  ctx.update({ performance: { ...ctx.prefs().performance, ...change } });
}

/** `mb` as the list shows it: 512 MB, 1 GB, 1.5 GB. */
function memoryLabel(mb: number): string {
  return mb < 1024 ? `${mb} MB` : `${mb / 1024} GB`;
}

/** A select over a few numeric steps, the default one marked `(default)`. */
function stepRow(
  ctx: SettingsContext,
  row: {
    label: string;
    name: string;
    steps: readonly number[];
    defaultStep: number;
    current: number;
    labelOf: (step: number) => string;
    key: keyof PerformancePrefs;
  },
): HTMLElement {
  return new Select<string>({
    label: row.label,
    name: row.name,
    options: row.steps.map((step) => ({
      value: String(step),
      label: `${row.labelOf(step)}${step === row.defaultStep ? ' (default)' : ''}`,
    })),
    value: String(row.current),
    onChange: (value) => setPerformance(ctx, { [row.key]: Number(value) }),
  }).element;
}

export function studioMemoryControl(ctx: SettingsContext): HTMLElement {
  return stepRow(ctx, {
    label: 'Media memory limit',
    name: 'studio-memory',
    steps: STUDIO_MEMORY_STEPS_MB,
    defaultStep: DEFAULT_PERFORMANCE_PREFS.studioMemoryMb,
    current: ctx.prefs().performance.studioMemoryMb,
    labelOf: memoryLabel,
    key: 'studioMemoryMb',
  });
}

export function ffmpegFramesControl(ctx: SettingsContext): HTMLElement {
  return stepRow(ctx, {
    label: 'Frames in flight to ffmpeg',
    name: 'ffmpeg-frames',
    steps: FFMPEG_FRAMES_IN_FLIGHT_STEPS,
    defaultStep: DEFAULT_PERFORMANCE_PREFS.ffmpegFramesInFlight,
    current: ctx.prefs().performance.ffmpegFramesInFlight,
    labelOf: String,
    key: 'ffmpegFramesInFlight',
  });
}

export function ffmpegThreadsControl(ctx: SettingsContext): HTMLElement {
  return stepRow(ctx, {
    label: 'ffmpeg threads',
    name: 'ffmpeg-threads',
    steps: FFMPEG_THREADS_STEPS,
    defaultStep: DEFAULT_PERFORMANCE_PREFS.ffmpegThreads,
    current: ctx.prefs().performance.ffmpegThreads,
    // The default (0) reads "Automatic (default)".
    labelOf: (threads) => (threads === 0 ? 'Automatic' : String(threads)),
    key: 'ffmpegThreads',
  });
}
