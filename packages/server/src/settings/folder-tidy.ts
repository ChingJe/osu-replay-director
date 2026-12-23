/**
 * Tidying the application's settings folder at start-up: the temporary files of writes a crash
 * cut short, and the copies of unreadable files set aside (`<name>.damaged`), of which only the
 * newest few are kept, but for `keepEveryCopyOf`. Only files the application itself writes are looked at.
 */

import path from 'node:path';
import { pruneAside } from '../fs/aside.ts';
import { removeAtomicTemporaries } from '../fs/temporaries.ts';

/** How many set-aside copies of one settings file are kept; older ones are removed. */
export const KEPT_ASIDE_COPIES = 3;

/**
 * A temporary file younger than this may belong to a write of this run (the application has
 * started to write by the time it tidies), so it is left.
 */
export const SETTINGS_TEMPORARY_MIN_AGE_MS = 10 * 60 * 1000;

export interface SettingsFolderTidyOptions {
  /** The folder. */
  folder: string;
  /** The names of the files the application writes in it. */
  files: readonly string[];
  /** Those of `files` whose copies are never removed: something still needed is named nowhere else. */
  keepEveryCopyOf: readonly string[];
  /** The current time, ms. */
  now: number;
  warn(message: string, error?: unknown): void;
}

/** Tidies the folder; a failure is reported through `warn` and never stops the rest. */
export async function tidySettingsFolder(options: SettingsFolderTidyOptions): Promise<void> {
  const { folder, files, keepEveryCopyOf, warn } = options;
  const own = new Set(files);
  try {
    await removeAtomicTemporaries(folder, {
      isTarget: (target) => own.has(target),
      now: options.now,
      maxAgeMs: SETTINGS_TEMPORARY_MIN_AGE_MS,
      onError: (file, error) =>
        warn(`The leftover file ${path.basename(file)} could not be removed.`, error),
    });
  } catch (error) {
    warn('The settings folder could not be tidied.', error);
  }
  for (const name of files) {
    if (keepEveryCopyOf.includes(name)) continue;
    try {
      await pruneAside(path.join(folder, name), KEPT_ASIDE_COPIES, (copy, error) =>
        warn(`The old copy ${path.basename(copy)} could not be removed.`, error),
      );
    } catch (error) {
      warn('The settings folder could not be tidied.', error);
    }
  }
}
