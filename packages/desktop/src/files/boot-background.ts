/**
 * The window's background colour from the last run: the colour of the theme the user had, kept in
 * a settings file of the main process. The window is created (and shown) before the page has
 * read its settings, so it and the loading page show this colour instead of a default that would
 * flash once before the page's own colour replaced it. A missing or damaged file gives the
 * default.
 */
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isWindowBackground } from '@ord/core';
import { writeFileAtomic } from '@ord/server';

/** The settings file of the colour, in the application's settings folder. */
export const BOOT_BACKGROUND_FILE = 'boot-background.json';

/** The colour used until a run has kept one. */
export const DEFAULT_BOOT_BACKGROUND = '#15151c';

export interface BootBackground {
  /** The colour to show now: the last one kept, or the default. */
  current(): string;
  /** Keeps `color` (`#rrggbb`) for the next start; nothing is written when it is the colour already kept. */
  remember(color: string): Promise<void>;
}

/** The colour of `file`; the default when it is missing or not of the expected form. */
async function readColor(file: string): Promise<string> {
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
    const color = (parsed as { color?: unknown } | null)?.color;
    return isWindowBackground(color) ? color.toLowerCase() : DEFAULT_BOOT_BACKGROUND;
  } catch {
    return DEFAULT_BOOT_BACKGROUND;
  }
}

/** The colour kept in `file`, read now (a small file, read before the window is made). */
export async function createBootBackground(file: string): Promise<BootBackground> {
  /** The colour in the file (and so the one in use): it changes only once a write has succeeded. */
  let color = await readColor(file);
  /** The colour the last request asked for, written or not yet: what a new request is compared with. */
  let wanted = color;
  /** Saves run one after another. */
  let saving: Promise<void> = Promise.resolve();
  return {
    current: () => color,
    remember(next) {
      if (!isWindowBackground(next)) return Promise.reject(new Error('Not a #rrggbb colour.'));
      const normal = next.toLowerCase();
      if (normal === wanted) return saving;
      wanted = normal;
      const save = saving.then(async () => {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFileAtomic(file, `${JSON.stringify({ color: normal })}\n`);
        color = normal;
      });
      // A write that failed is no longer what is wanted, so that asking again tries again.
      save.catch(() => {
        if (wanted === normal) wanted = color;
      });
      // A failed save does not stop the later ones.
      saving = save.catch(() => {});
      return save;
    },
  };
}
