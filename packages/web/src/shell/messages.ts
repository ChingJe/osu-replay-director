/** Messages for the user about failed calls and imports. */

import type { ApiErrorCode, ImportResult } from '@ord/core';
import { IpcCallError } from '../library/ipc.ts';
import type { ToastKind } from '../ui/toast.ts';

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
  SOURCE_UNAVAILABLE: 'This osu! folder cannot be read right now. Check the osu! folder settings.',
  BAD_REQUEST: 'The request was malformed.',
  IN_USE: 'The files are in use (for example by a playing beatmap). Close it and try again.',
  INTERNAL: 'Something went wrong in the application.',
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

/**
 * What to tell the user about an import: one success message counting what
 * was imported, and one error message per file that failed (the main
 * process's message, which never contains absolute paths).
 */
export function importSummary(
  results: readonly ImportResult[],
): { text: string; kind: ToastKind }[] {
  const messages: { text: string; kind: ToastKind }[] = [];
  const imported = { beatmapset: 0, skin: 0, replay: 0 };
  for (const result of results) {
    if (result.ok) imported[result.type]++;
  }
  const plural = (count: number, noun: string): string | null =>
    count > 0 ? `${count} ${noun}${count === 1 ? '' : 's'}` : null;
  const parts = [
    plural(imported.beatmapset, 'beatmap set'),
    plural(imported.skin, 'skin'),
    plural(imported.replay, 'replay'),
  ].filter((part) => part !== null);
  if (parts.length > 0) {
    const list =
      parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
    messages.push({ text: `Imported ${list}.`, kind: 'success' });
  }
  for (const result of results) {
    if (!result.ok) {
      messages.push({ text: `${baseName(result.path)}: ${result.error.message}`, kind: 'error' });
    }
  }
  return messages;
}
