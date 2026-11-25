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

export function studioMemoryControl(ctx: SettingsContext): HTMLElement {
  return new Select<string>({
    label: 'Media memory limit',
    name: 'studio-memory',
    options: STUDIO_MEMORY_STEPS_MB.map((mb) => ({
      value: String(mb),
      label: `${memoryLabel(mb)}${mb === DEFAULT_PERFORMANCE_PREFS.studioMemoryMb ? ' (default)' : ''}`,
    })),
    value: String(ctx.prefs().performance.studioMemoryMb),
    onChange: (value) => setPerformance(ctx, { studioMemoryMb: Number(value) }),
  }).element;
}

export function ffmpegFramesControl(ctx: SettingsContext): HTMLElement {
  return new Select<string>({
    label: 'Frames in flight to ffmpeg',
    name: 'ffmpeg-frames',
    options: FFMPEG_FRAMES_IN_FLIGHT_STEPS.map((frames) => ({
      value: String(frames),
      label: `${frames}${frames === DEFAULT_PERFORMANCE_PREFS.ffmpegFramesInFlight ? ' (default)' : ''}`,
    })),
    value: String(ctx.prefs().performance.ffmpegFramesInFlight),
    onChange: (value) => setPerformance(ctx, { ffmpegFramesInFlight: Number(value) }),
  }).element;
}

export function ffmpegThreadsControl(ctx: SettingsContext): HTMLElement {
  return new Select<string>({
    label: 'ffmpeg threads',
    name: 'ffmpeg-threads',
    options: FFMPEG_THREADS_STEPS.map((threads) => ({
      value: String(threads),
      label: threads === 0 ? 'Automatic (default)' : String(threads),
    })),
    value: String(ctx.prefs().performance.ffmpegThreads),
    onChange: (value) => setPerformance(ctx, { ffmpegThreads: Number(value) }),
  }).element;
}
