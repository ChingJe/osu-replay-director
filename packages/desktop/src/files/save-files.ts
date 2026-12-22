/**
 * Files the main process writes where the user chose in its save dialog (layout presets,
 * thumbnails): the name it offers, made safe for a file name on every system, and the
 * extension the file gets when the user typed a name without it.
 */
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { isReservedDeviceName, removeForbiddenCharacters } from '@ord/core';
import { OrdError } from '@ord/server';
import type { OsuFolders } from '@ord/server';

/** The parts of Electron's save dialog the handlers use. */
export interface SaveDialogOptions {
  title: string;
  defaultPath: string;
  filters: Array<{ name: string; extensions: string[] }>;
  /** `showOverwriteConfirmation`: asks before replacing a file (Linux does not by default). */
  properties: Array<'showOverwriteConfirmation'>;
}

/**
 * The file name `name` is offered under with `extension` (`.png`): without the characters no
 * name may hold and trailing dots and spaces, `fallback` when nothing is left, and with a `_`
 * after a name Windows reserves for a device (`CON`).
 */
export function offeredFileName(name: string, extension: string, fallback: string): string {
  const safe = removeForbiddenCharacters(name)
    .replace(/[. ]+$/, '')
    .trim();
  const base = safe === '' ? fallback : safe;
  return `${isReservedDeviceName(base) ? `${base}_` : base}${extension}`;
}

/**
 * The save dialog `save`, whose answer is refused (WRITE_FAILED) when it lies in an osu! folder.
 * Every file and folder the user names to be written goes through it.
 */
export function outsideOsu<O>(
  save: (options: O) => Promise<string | null>,
  osuFolders: Pick<OsuFolders, 'refuse'>,
): (options: O) => Promise<string | null> {
  return async (options) => {
    const chosen = await save(options);
    if (chosen !== null) await osuFolders.refuse(chosen);
    return chosen;
  };
}

async function exists(file: string): Promise<boolean> {
  try {
    await lstat(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * `file` with `extension` when it was chosen without it. The save dialog asked before
 * replacing the file chosen, but not this other one: BAD_REQUEST when it already exists.
 */
export async function withExtension(file: string, extension: string): Promise<string> {
  if (file.toLowerCase().endsWith(extension)) return file;
  const named = `${file}${extension}`;
  if (await exists(named)) {
    throw new OrdError(
      'BAD_REQUEST',
      `A file named ${path.basename(named)} is already there; choose another name, or choose that file to replace it.`,
    );
  }
  return named;
}
