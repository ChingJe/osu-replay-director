/**
 * What the export queue panel shows of the queue, as pure functions: each item's state and
 * progress in words, and the queue with a progress report applied.
 */

import { formatClockTime } from '@ord/core';
import { formatBytes, formatCount } from '../text-format.ts';
import type { ExportProgress, ExportQueueItem, ExportQueueState, ExportState } from '@ord/core';
import { failureReason } from './failure-model.ts';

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

/** `1:05`, `1:02:03` */
export function formatDuration(seconds: number): string {
  return formatClockTime(seconds, 'round', true);
}

/** What an export says while it starts again with software encoding, before it draws frames. */
const SOFTWARE_RETRY_LABEL =
  'Hardware encoder stopped responding — retrying with software encoding';

/**
 * "Rendering 1,234 / 5,678 frames · 85.2 fps · 1:05 left"; after the graphics card's encoder
 * stopped answering, the retry says so until it draws frames, and then "· software encoding".
 */
export function progressText(progress: ExportProgress): string {
  const retry = progress.softwareRetry === true;
  if (retry && (progress.phase === 'preparing' || progress.phase === 'audio')) {
    return SOFTWARE_RETRY_LABEL;
  }
  const parts = [PHASE_LABELS[progress.phase]];
  if (progress.phase === 'video' && progress.frames > 0) {
    parts[0] = `${parts[0]} ${formatCount(progress.frame)} / ${formatCount(progress.frames)} frames`;
  }
  if (retry) parts.push('software encoding');
  if (progress.renderFps !== null) parts.push(`${progress.renderFps.toFixed(1)} fps`);
  if (progress.etaSeconds !== null) parts.push(`${formatDuration(progress.etaSeconds)} left`);
  return parts.join(' · ');
}

/** `fileName` in two: what may be cut off with "…", and its last word, number and extension. */
export function fileNameParts(fileName: string): [start: string, end: string] {
  const end = /\S{1,12}( \(\d+\))?\.\w+$/u.exec(fileName)?.[0] ?? '';
  return [fileName.slice(0, fileName.length - end.length), end];
}

/** The second line of an item: its progress, error, size or place in the queue. */
export function itemDetail(item: ExportQueueItem): string {
  switch (item.state) {
    case 'running':
      return item.progress ? progressText(item.progress) : 'Starting…';
    case 'failed':
      return failureReason(item);
    case 'done':
      return [
        'Done',
        ...(item.bytes === null ? [] : [formatBytes(item.bytes)]),
        ...(item.youtubeFiles === 'both' ? ['with thumbnail and text'] : []),
        ...(item.youtubeFiles === 'text' ? ['with text'] : []),
      ].join(' · ');
    default:
      return STATE_LABELS[item.state];
  }
}

/**
 * The line that says a finished video's loudness fell short of its target because of the peak
 * ceiling; null when it did not. Information, shown apart from the warnings.
 */
export function loudnessNote(item: ExportQueueItem): string | null {
  const { peakLimited } = item;
  if (item.state !== 'done' || peakLimited === null) return null;
  const tenth = (lufs: number) => Number(lufs.toFixed(1)).toString();
  return `Loudness reached ${tenth(peakLimited.reachedLufs)} LUFS, not ${tenth(peakLimited.targetLufs)}: limited by the -1 dBFS peak ceiling.`;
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
