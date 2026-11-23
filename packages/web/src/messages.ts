/** Messages for the user about failed calls and imports. */

import type {
  ApiErrorCode,
  ImportChange,
  ImportKind,
  ImportResult,
  MoveProblem,
  MoveProgress,
  PerformanceProgress,
  UseProblem,
} from '@ord/core';
import { IpcCallError } from './ipc.ts';

/** How a message to the user is meant: it sets the toast's icon and how long it stays. */
export type ToastKind = 'info' | 'success' | 'warning' | 'error';

const ERROR_MESSAGES: Readonly<Record<ApiErrorCode, string>> = {
  UNSUPPORTED_TYPE: 'Only .osz, .osk and .osr files can be imported.',
  INVALID_NAME: 'The file name cannot be used.',
  INVALID_ARCHIVE: 'The archive is corrupt or cannot be extracted.',
  UNSAFE_PATH: 'The archive contains unsafe paths and was rejected.',
  ARCHIVE_TOO_LARGE: 'The archive is too large when extracted.',
  TOO_MANY_FILES: 'The archive contains too many files.',
  NO_STANDARD_DIFFICULTY: 'The beatmap set has no osu!standard difficulty.',
  INVALID_REPLAY: 'The file is not a valid osu!standard replay.',
  FILE_TOO_LARGE: 'The file is too large.',
  NOT_FOUND: 'Not found.',
  CONFLICT: 'That is already there, or the name is taken. Choose another name.',
  SOURCE_UNAVAILABLE: 'This osu! folder cannot be read right now. Check the osu! folder settings.',
  BAD_REQUEST: 'The request was malformed.',
  IN_USE: 'The files are in use (for example by a playing beatmap). Close it and try again.',
  INTERNAL: 'Something went wrong in the application.',
  READ_ONLY: 'Items from an osu! folder are read-only and cannot be changed here.',
  TARGET_NOT_EMPTY: 'The destination folder must be empty.',
  NO_SPACE: 'There is not enough free space at the destination.',
  LIBRARY_MOVING: 'The library is being moved. Try again when the move has finished.',
  IMPORT_RUNNING:
    'Files are being imported. Wait until they are done, or cancel them, then try again.',
  OLD_LIBRARY_LEFT:
    'The old folder of an earlier library move is still there. Restart the application to remove it, then try again.',
  RESTART_REQUIRED:
    'The library folder could not be switched. Restart the application to use the library.',
  HELPER_UNAVAILABLE:
    'Star ratings and pp cannot be computed: the helper program is missing or not working.',
  API_NOT_CONFIGURED: 'The osu! API is not set up. Connect it in Settings → osu! API.',
  API_UNAUTHORIZED:
    'The osu! website refused the client id or secret. Check them in Settings → osu! API.',
  API_UNREACHABLE: 'The osu! website cannot be reached. Check your internet connection.',
  API_RATE_LIMITED: 'Too many requests to the osu! website. Try again in a minute.',
  API_ERROR: 'The osu! website answered with an error. Try again later.',
  REPLAY_UNAVAILABLE: 'The osu! website has no replay for this score.',
  KEYCHAIN_UNAVAILABLE:
    'This system offers no keychain to keep the osu! API secret in, so the API cannot be set up.',
  FFMPEG_UNAVAILABLE: 'No working ffmpeg was found. Choose it in Settings → Video export.',
  ENCODER_UNAVAILABLE: 'The chosen video encoder does not work on this computer.',
  WRITE_FAILED:
    'A file could not be saved. Check that the library folder can be written to and has free space.',
  CANCELLED: 'The export was cancelled.',
};

/** Turns any failure into a message for the user. */
export function describeError(error: unknown): string {
  if (error instanceof IpcCallError && error.code !== null) return ERROR_MESSAGES[error.code];
  return error instanceof Error ? error.message : 'Something unexpected went wrong.';
}

/** The base name of a path, for messages (either separator). */
export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The beginning of the message for each change an import made, and its kind. */
const IMPORT_CHANGES: readonly { change: ImportChange; lead: string; kind: ToastKind }[] = [
  { change: 'added', lead: 'Imported', kind: 'success' },
  { change: 'updated', lead: 'Updated', kind: 'success' },
  { change: 'unchanged', lead: 'Already in the library:', kind: 'info' },
];

/** "2 beatmap sets and 1 skin", or null when the counts are all 0. */
function countList(counts: Readonly<Record<ImportKind, number>>): string | null {
  const plural = (count: number, noun: string): string | null =>
    count > 0 ? `${count} ${noun}${count === 1 ? '' : 's'}` : null;
  const parts = [
    plural(counts.beatmapset, 'beatmap set'),
    plural(counts.skin, 'skin'),
    plural(counts.replay, 'replay'),
  ].filter((part) => part !== null);
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/**
 * What to tell the user about an import: one message for each change it
 * made (what was added, what was updated, and what was already in the
 * library unchanged), counting the items, and one error message per file that
 * failed (the main process's message, which never contains absolute paths).
 */
export function importSummary(
  results: readonly ImportResult[],
): { text: string; kind: ToastKind }[] {
  const messages: { text: string; kind: ToastKind }[] = [];
  for (const { change, lead, kind } of IMPORT_CHANGES) {
    const counts = { beatmapset: 0, skin: 0, replay: 0 };
    for (const result of results) {
      if (result.ok && result.change === change) counts[result.type]++;
    }
    const list = countList(counts);
    if (list !== null) messages.push({ text: `${lead} ${list}.`, kind });
  }
  for (const result of results) {
    if (!result.ok) {
      // A file the main process no longer knew has no path.
      const text =
        result.path === ''
          ? result.error.message
          : `${baseName(result.path)}: ${result.error.message}`;
      messages.push({ text, kind: 'error' });
    }
  }
  return messages;
}

/** Why a folder cannot become the library folder, for the move dialog. */
export const MOVE_PROBLEM_TEXTS: Readonly<Record<MoveProblem, string>> = {
  fixed:
    'The library folder is set by the ORD_DATA_DIR environment variable, so it cannot be moved here.',
  same: 'This already is the library folder.',
  insideLibrary: 'The new folder cannot be inside the current library folder.',
  containsLibrary: 'The new folder cannot contain the current library folder.',
  overlapsOsu: 'The new folder cannot be inside an osu! folder, or contain one.',
  overlapsCache: 'The new folder cannot overlap the app’s cache folder.',
  notFolder: 'This is a file, not a folder.',
  notEmpty:
    'The folder holds other things, and so does its osu-replay-director folder. Choose an empty folder, or one without an osu-replay-director folder that holds things.',
  notWritable: 'The folder cannot be written to.',
  noSpace: 'There is not enough free space on that drive.',
};

/** Why a folder cannot be used as the existing library folder, for the dialog that uses one. */
export const USE_PROBLEM_TEXTS: Readonly<Record<UseProblem, string>> = {
  fixed:
    'The library folder is set by the ORD_DATA_DIR environment variable, so it cannot be changed here.',
  same: 'This already is the library folder in use.',
  notFolder: 'This is not a folder.',
  unreadable: 'The folder cannot be read.',
  notLibrary:
    'This folder is not a library: it lacks the songs, skins and replays folders a library has. Choose the folder an osu-replay-director library was kept in.',
  overlapsOsu: 'The library cannot be inside an osu! folder, or hold one.',
  overlapsCache: 'The library cannot overlap the app’s cache folder.',
  overlapsLibrary: 'This folder is inside the library in use, or holds it.',
};

/** `1,234`: a whole number with thousands separators. */
export function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

/** `1,234 sets`, `1 set`: a count with thousands separators and its noun (`many` defaults to `one` plus an `s`). */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

/** `1 file`, `2 files`: a count with its noun (`one`, and an `s` unless there is exactly one). */
export function countOf(count: number, one: string): string {
  return `${count} ${one}${count === 1 ? '' : 's'}`;
}

/** `1.5 GB`, `320 KB`, `12 bytes`: a size for people, in powers of 1,024. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) {
    const whole = Math.max(0, Math.round(bytes || 0));
    return `${whole} byte${whole === 1 ? '' : 's'}`;
  }
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

const MOVE_PHASES: Readonly<Record<MoveProgress['phase'], string>> = {
  copy: 'Copying files',
  verify: 'Checking the copies',
  remove: 'Removing the old files',
};

/** What the move dialog says while the library moves: `Copying files… 12 of 340 (4.1 MB of 96 MB)`. */
export function moveProgressText(progress: MoveProgress): string {
  const files = `${progress.done.toLocaleString('en-US')} of ${progress.total.toLocaleString('en-US')}`;
  const sizes =
    progress.totalBytes > 0
      ? ` (${formatBytes(progress.bytes)} of ${formatBytes(progress.totalBytes)})`
      : '';
  return `${MOVE_PHASES[progress.phase]}… ${files}${sizes}`;
}

/** What the list's header says while star ratings or pp are computed: `Computing star ratings… 120/1,600`. */
export function performanceText(progress: PerformanceProgress): string {
  const what = progress.phase === 'difficulties' ? 'star ratings' : 'pp of the replays';
  return `Computing ${what}… ${progress.done.toLocaleString('en-US')}/${progress.total.toLocaleString('en-US')}`;
}

/**
 * The line under the choice of encoder, in the export dialog and in the settings: which one is
 * usually faster, and what the other has to offer.
 */
export const ENCODER_HELP =
  'Built-in is usually the fastest (Opus audio). ffmpeg offers AAC, x264, HEVC and more options.';
