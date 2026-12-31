/** Messages for the user about failed calls and imports. */

import type {
  ApiErrorCode,
  ImportChange,
  ImportKind,
  ImportResult,
  IpcError,
  MoveProblem,
  MoveProgress,
  PerformanceProgress,
  UseProblem,
} from '@ord/core';
import { CHOOSE_OSU_AGAIN, NO_FFMPEG } from '@ord/core';
import { IpcCallError } from './ipc.ts';
import { formatBytes, formatCount, plural } from './text-format.ts';

/** How a message to the user is meant: it sets the toast's icon and how long it stays. */
export type ToastKind = 'info' | 'success' | 'warning' | 'error';

/** Whose sentence a person reads for a code: the server's own, or the one here. */
type Told = readonly [whose: 'server' | 'general', general: string];

/**
 * `server`: every sentence the server sends with the code is written for a person. `general`: some
 * of them hold a path nobody chose, a channel's name, numbers of the program or another program's
 * own words, so none is shown. The sentence here also stands in for an empty one.
 */
const ERROR_MESSAGES: Readonly<Record<ApiErrorCode, Told>> = {
  UNSUPPORTED_TYPE: ['server', 'This kind of file cannot be used here.'],
  INVALID_NAME: ['general', 'The file name cannot be used.'],
  INVALID_ARCHIVE: ['server', 'The archive is corrupt or cannot be extracted.'],
  UNSAFE_PATH: ['general', 'The archive contains unsafe paths and was rejected.'],
  ARCHIVE_TOO_LARGE: ['general', 'The archive is too large when extracted.'],
  TOO_MANY_FILES: ['general', 'The archive contains too many files.'],
  NO_STANDARD_DIFFICULTY: ['general', 'The beatmap set has no osu!standard difficulty.'],
  INVALID_REPLAY: ['general', 'The file is not a valid osu!standard replay.'],
  FILE_TOO_LARGE: ['server', 'The file is too large.'],
  NOT_FOUND: ['server', 'That is not there any more.'],
  CONFLICT: ['server', 'That is already there, or the name is taken. Choose another name.'],
  SOURCE_UNAVAILABLE: [
    'general',
    'This osu! folder cannot be read right now. Check the osu! folder settings.',
  ],
  BAD_REQUEST: ['server', 'That cannot be done.'],
  INVALID_CALL: ['general', 'Something went wrong in the application.'],
  IN_USE: [
    'server',
    'A file is in use by another program (a playing beatmap or a video player, say). Close it and try again.',
  ],
  INTERNAL: ['general', 'Something went wrong in the application.'],
  READ_ONLY: ['general', 'Items from an osu! folder are read-only and cannot be changed here.'],
  TARGET_NOT_EMPTY: ['server', 'The destination folder must be empty.'],
  NO_SPACE: ['server', 'There is not enough free space at the destination.'],
  LIBRARY_MOVING: ['general', 'The library is being moved. Try again when the move has finished.'],
  IMPORT_RUNNING: [
    'general',
    'Files are being imported. Wait until they are done, or cancel them, then try again.',
  ],
  EXPORT_RUNNING: [
    'general',
    'Videos are being exported or are waiting to be. Wait until they are done, or cancel them, then try again.',
  ],
  OLD_LIBRARY_LEFT: [
    'general',
    'The old folder of an earlier library move is still there, because another program uses files in it. Close that program, then try again.',
  ],
  RESTART_REQUIRED: [
    'general',
    'The library folder could not be switched. Restart the application to use the library.',
  ],
  HELPER_UNAVAILABLE: [
    'general',
    'Star ratings and pp cannot be computed: the helper program is missing or not working.',
  ],
  API_NOT_CONFIGURED: ['general', 'The osu! API is not set up. Connect it in Settings → osu! API.'],
  API_UNAUTHORIZED: [
    'general',
    'The osu! website refused the client id or secret. Check them in Settings → osu! API.',
  ],
  API_UNREACHABLE: [
    'general',
    'The osu! website cannot be reached. Check your internet connection.',
  ],
  API_RATE_LIMITED: ['server', 'Too many requests to the osu! website. Try again in a minute.'],
  API_ERROR: ['general', 'The osu! website answered with an error. Try again later.'],
  REPLAY_UNAVAILABLE: ['general', 'The osu! website has no replay for this score.'],
  NO_PLAYER: [
    'general',
    'No program on this computer plays this file. Use Show in folder and open it from there.',
  ],
  KEYCHAIN_UNAVAILABLE: [
    'general',
    'This system offers no keychain to keep the osu! API secret in, so the API cannot be set up.',
  ],
  FFMPEG_UNAVAILABLE: ['server', NO_FFMPEG],
  ENCODER_UNAVAILABLE: ['general', 'The chosen video encoder does not work on this computer.'],
  WRITE_FAILED: [
    'server',
    'A file could not be saved. Check that the folder can be written to and has free space.',
  ],
  FOLDER_UNREACHABLE: [
    'server',
    'A folder cannot be reached. Check that its drive is connected, then try again.',
  ],
  NEWER_VERSION: [
    'server',
    'A newer version of osu-replay-director made this file. Update the app to use it.',
  ],
  CHANGED_ELSEWHERE: ['server', 'The file was changed elsewhere, so it was not written over.'],
  CANCELLED: ['server', 'That was cancelled.'],
};

const UNEXPECTED = 'Something unexpected went wrong.';

/** What a person reads of a failure the main process sent. */
export function describeIpcError({ code, message }: IpcError): string {
  const [whose, general] = ERROR_MESSAGES[code];
  return whose === 'server' && message !== '' ? message : general;
}

/** Turns any failure into a message for the user. */
export function describeError(error: unknown): string {
  if (error instanceof IpcCallError && error.code !== null) {
    return describeIpcError({ code: error.code, message: error.message });
  }
  return error instanceof Error ? error.message : UNEXPECTED;
}

/** Like {@link describeError} for what may be the program's own failure, whose words are for the log. */
export function describeFailure(error: unknown): string {
  return error instanceof IpcCallError ? describeError(error) : UNEXPECTED;
}

/** The failure to open the project `name` that was just made, and is there. */
export const createdNotOpened = (name: string, error: unknown): Error =>
  new Error(`Created “${name}”, but it could not be opened: ${describeError(error)}`, {
    cause: error,
  });

/** The base name of a path, for messages (either separator). */
export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The notice of a replay downloaded from the osu! website, named by the player of its score. */
export function downloadedReplayNotice(
  player: string,
  change: ImportChange,
): { text: string; kind: ToastKind } {
  return change === 'unchanged'
    ? { text: `The replay of ${player} is already in the library.`, kind: 'info' }
    : { text: `Downloaded the replay of ${player}.`, kind: 'success' };
}

/** The beginning of the message for each change an import made, and its kind. */
const IMPORT_CHANGES: readonly { change: ImportChange; lead: string; kind: ToastKind }[] = [
  { change: 'added', lead: 'Imported', kind: 'success' },
  { change: 'updated', lead: 'Updated', kind: 'success' },
  { change: 'unchanged', lead: 'Already in the library:', kind: 'info' },
];

/** "2 beatmap sets and 1 skin", or null when the counts are all 0. */
function countList(counts: Readonly<Record<ImportKind, number>>): string | null {
  const some = (count: number, noun: string): string | null =>
    count > 0 ? plural(count, noun) : null;
  const parts = [
    some(counts.beatmapset, 'beatmap set'),
    some(counts.skin, 'skin'),
    some(counts.replay, 'replay'),
  ].filter((part) => part !== null);
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/**
 * What to tell the user about an import: one message for each change it
 * made (what was added, what was updated, and what was already in the
 * library unchanged), counting the items, and one error message per file that
 * failed.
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
      const why = describeIpcError(result.error);
      const text = result.path === '' ? why : `${baseName(result.path)}: ${why}`;
      messages.push({ text, kind: 'error' });
    }
  }
  return messages;
}

/** Why a folder cannot become the library folder, for the move dialog. */
export const MOVE_PROBLEM_TEXTS: Readonly<Record<MoveProblem, string>> = {
  fixed:
    'The library folder is set by the ORD_DATA_DIR environment variable, so it cannot be moved here.',
  linkedFolder:
    'The library holds a link to another folder, whose files would not be moved. Replace the link with the folder itself, then try again:',
  holdsOsu:
    'A folder of the library is, or looks like, a folder of osu!, which is never moved. Keep osu! in a folder of its own outside the library folder, then try again:',
  same: 'This already is the library folder.',
  insideLibrary: 'The new folder cannot be inside the current library folder.',
  containsLibrary: 'The new folder cannot contain the current library folder.',
  overlapsOsu: 'The new folder cannot be inside an osu! folder, or contain one.',
  knownSongs:
    'The new folder cannot be inside an osu! Songs folder that was found before. Choose another folder. The Songs folder:',
  chooseOsu: CHOOSE_OSU_AGAIN,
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
  knownSongs:
    'The library cannot be inside an osu! Songs folder that was found before. The Songs folder:',
  chooseOsu: CHOOSE_OSU_AGAIN,
  overlapsCache: 'The library cannot overlap the app’s cache folder.',
  overlapsLibrary: 'This folder is inside the library in use, or holds it.',
};

const MOVE_PHASES: Readonly<Record<MoveProgress['phase'], string>> = {
  copy: 'Copying files',
  verify: 'Checking the copies',
  remove: 'Removing the old files',
};

/** What the move dialog says while the library moves: `Copying files… 12 of 340 (4.1 MB of 96 MB)`. */
export function moveProgressText(progress: MoveProgress): string {
  const files = `${formatCount(progress.done)} of ${formatCount(progress.total)}`;
  const sizes =
    progress.totalBytes > 0
      ? ` (${formatBytes(progress.bytes)} of ${formatBytes(progress.totalBytes)})`
      : '';
  return `${MOVE_PHASES[progress.phase]}… ${files}${sizes}`;
}

/** What the list's header says while star ratings or pp are computed: `Computing star ratings… 120/1,600`. */
export function performanceText(progress: PerformanceProgress): string {
  const what = progress.phase === 'difficulties' ? 'star ratings' : 'pp of the replays';
  return `Computing ${what}… ${formatCount(progress.done)}/${formatCount(progress.total)}`;
}

/** The hint under Shutter in the settings. */
export const SHUTTER_HELP =
  'How much of each frame’s time the blur covers. A smaller shutter blurs over less, so motion looks sharper; rendering takes the same time.';

/** The "?" beside Motion blur in the export dialog. */
export const MOTION_BLUR_HELP =
  'Blends several rendered frames into each frame of the video. Shutter is the share of the frame’s time they cover: smaller looks sharper, at the same cost.';

/** The "?" beside YouTube files, in the export dialog and in the settings. */
export const YOUTUBE_FILES_HELP =
  'Saves two more files beside the video, with the video’s name: the thumbnail (PNG, 1280 × 720) and a text file with the YouTube title on its first line and the description below it. Both come from the project’s Thumbnail workspace. Nothing is uploaded.';

/**
 * The line under the choice of encoder, in the export dialog and in the settings: which one is
 * usually faster, and what the other has to offer.
 */
export const ENCODER_HELP =
  'Built-in is usually the fastest (Opus audio). ffmpeg offers AAC, x264, HEVC and more options.';
