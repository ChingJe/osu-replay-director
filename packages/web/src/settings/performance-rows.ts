/**
 * The rows of the Performance category: what this computer spends memory and work on. Each is
 * one of a few steps or choices (`performance-prefs.ts`), the default marked in the list.
 */

import {
  DEFAULT_PERFORMANCE_PREFS,
  FFMPEG_FRAMES_IN_FLIGHT_STEPS,
  FFMPEG_THREADS_STEPS,
  LIBRARY_PICTURE_STEPS_MB,
  PREVIEW_RATE_CHOICES,
  STUDIO_MEMORY_STEPS_MB,
} from '../prefs/performance-prefs.ts';
import type { PerformancePrefs, PreviewRateChoice } from '../prefs/performance-prefs.ts';
import {
  currentDisplayRate,
  onDisplayRateChange,
  previewRateOf,
} from '../studio/preview/display-rate.ts';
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

export function libraryPicturesControl(ctx: SettingsContext): HTMLElement {
  return stepRow(ctx, {
    label: 'Library picture cache',
    name: 'library-pictures',
    steps: LIBRARY_PICTURE_STEPS_MB,
    defaultStep: DEFAULT_PERFORMANCE_PREFS.libraryPictureCacheMb,
    current: ctx.prefs().performance.libraryPictureCacheMb,
    labelOf: memoryLabel,
    key: 'libraryPictureCacheMb',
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

/** The choice as the list shows it: the rates the other two follow are in their labels. */
export function previewRateLabel(ctx: SettingsContext, choice: PreviewRateChoice): string {
  switch (choice) {
    case 30:
      return '30 fps';
    case 60:
      return '60 fps (default)';
    case 'export':
      return `Match the export (${ctx.prefs().export.video.fps} fps)`;
    case 'display':
      return `Match display (${currentDisplayRate()} Hz)`;
  }
}

const following = new WeakSet<SettingsContext>();

export function previewRateControl(ctx: SettingsContext): HTMLElement {
  // "Match display (N Hz)" and the line under the name follow a measuring that ends while open.
  // The row is built again on every change, the subscription is made once per open settings.
  if (!following.has(ctx)) {
    following.add(ctx);
    onDisplayRateChange(() => ctx.refreshRow('preview-rate'), ctx.signal);
  }
  return new Select<string>({
    label: 'Preview frame rate',
    name: 'preview-rate',
    options: PREVIEW_RATE_CHOICES.map((choice) => ({
      value: String(choice),
      label: previewRateLabel(ctx, choice),
    })),
    value: String(ctx.prefs().performance.previewRate),
    onChange: (value) => {
      const choice = PREVIEW_RATE_CHOICES.find((candidate) => String(candidate) === value)!;
      setPerformance(ctx, { previewRate: choice });
      // The line under the name tells what the choice costs.
      ctx.refreshRow('preview-rate');
    },
  }).element;
}

/**
 * The line under "Preview frame rate" for a choice other than the default: what it costs or
 * gives up, against 60 fps. Nothing for 60 fps, and for a choice that comes to 60 it says so.
 */
export function previewRateNote(ctx: SettingsContext): string[] {
  const { previewRate } = ctx.prefs().performance;
  if (previewRate === DEFAULT_PERFORMANCE_PREFS.previewRate) return [];
  const rate = previewRateOf(previewRate, currentDisplayRate(), ctx.prefs().export.video.fps);
  if (rate < 60) return ['Motion in the preview is less smooth. The export is not affected.'];
  const display = previewRate === 'display';
  if (rate === 60) {
    return [
      `${display ? 'This display runs at 60 Hz' : 'The export is 60 fps'}, so this is the same as 60 fps.`,
    ];
  }
  const times = String(Math.round((rate / 60) * 10) / 10);
  return [
    `${times}× the drawing work of 60 fps${display ? ` on this ${rate} Hz display` : `, as the export is ${rate} fps`}.`,
  ];
}
