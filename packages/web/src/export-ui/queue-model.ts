/**
 * What the export queue panel shows of the queue, as pure functions: each item's state and
 * progress in words, the toolbar ring's share, and the queue with a progress report applied.
 */

import type { ExportProgress, ExportQueueItem, ExportQueueState, ExportState } from '@ord/core';

export const STATE_LABELS: Readonly<Record<ExportState, string>> = Object.freeze({
  queued: 'Waiting',
  running: 'Exporting',
  cancelling: 'Cancelling…',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
});

const PHASE_LABELS: Readonly<Record<ExportProgress['phase'], string>> = Object.freeze({
  preparing: 'Preparing',
  audio: 'Mixing the audio',
  video: 'Rendering',
  finishing: 'Finishing',
});

export function isFinished(item: Pick<ExportQueueItem, 'state'>): boolean {
  return item.state === 'done' || item.state === 'failed' || item.state === 'cancelled';
}

/** `1:05`, `1:02:03` */
export function formatDuration(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

/** Share of the work done, 0–1 (the frames rendered); 0 before the video phase. */
export function progressShare(progress: ExportProgress | null): number {
  if (!progress || progress.frames === 0) return 0;
  if (progress.phase === 'finishing') return 1;
  return Math.min(1, progress.frame / progress.frames);
}

/** "Rendering 1,234 / 5,678 frames · 85.2 fps · 1:05 left" */
export function progressText(progress: ExportProgress): string {
  const parts = [PHASE_LABELS[progress.phase]];
  if (progress.phase === 'video' && progress.frames > 0) {
    parts[0] = `${parts[0]} ${progress.frame.toLocaleString('en-US')} / ${progress.frames.toLocaleString('en-US')} frames`;
  }
  if (progress.renderFps !== null) parts.push(`${progress.renderFps.toFixed(1)} fps`);
  if (progress.etaSeconds !== null) parts.push(`${formatDuration(progress.etaSeconds)} left`);
  return parts.join(' · ');
}

/** "120.5 MB" */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['kB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`;
}

/** The second line of an item: its progress, error, size or place in the queue. */
export function itemDetail(item: ExportQueueItem): string {
  switch (item.state) {
    case 'running':
      return item.progress ? progressText(item.progress) : 'Starting…';
    case 'failed':
      return item.error ?? 'The export failed.';
    case 'done':
      return item.bytes === null ? 'Done' : `Done · ${formatBytes(item.bytes)}`;
    default:
      return STATE_LABELS[item.state];
  }
}

/** The running item (or the one being cancelled), if any. */
export function runningItem(state: ExportQueueState): ExportQueueItem | null {
  return (
    state.items.find((item) => item.state === 'running' || item.state === 'cancelling') ?? null
  );
}

/** `state` with item `id`'s progress replaced; the same object when it is not listed. */
export function withProgress(
  state: ExportQueueState,
  id: string,
  progress: ExportProgress,
): ExportQueueState {
  if (!state.items.some((item) => item.id === id)) return state;
  return {
    ...state,
    items: state.items.map((item) => (item.id === id ? { ...item, progress } : item)),
  };
}
