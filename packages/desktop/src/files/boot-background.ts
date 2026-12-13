/**
 * The window's colours from the last run: the background of the theme and mode the user had and
 * the colour of the text on it, kept in a settings file of the main process. The window is
 * created (and shown) before the page has read its settings, so it and the loading page show
 * these colours instead of a default that would flash once before the page's own colours
 * replaced it (a light interface starts light from the first frame). A missing or damaged file
 * gives the defaults, and a file from before the text colour was kept gives the default text.
 */
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isWindowBackground } from '@ord/core';
import { writeFileAtomic } from '@ord/server';

/** The settings file of the colours, in the application's settings folder. */
export const BOOT_BACKGROUND_FILE = 'boot-background.json';

/** The background used until a run has kept one. */
export const DEFAULT_BOOT_BACKGROUND = '#15151c';

/** The text colour used until a run has kept one (the loading page's own grey). */
export const DEFAULT_BOOT_TEXT = '#93939d';

export interface BootBackground {
  /** The background to show now: the last one kept, or the default. */
  current(): string;
  /** The colour of the text on it: the last one kept, or the default. */
  currentText(): string;
  /**
   * Keeps `color` (`#rrggbb`) and `text` (the colour kept so far when left out) for the next
   * start; nothing is written when both are what is already kept.
   */
  remember(color: string, text?: string): Promise<void>;
}

interface BootLook {
  readonly color: string;
  readonly text: string;
}

/** The colours of `file`; the defaults when it is missing or not of the expected form. */
async function readLook(file: string): Promise<BootLook> {
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8')) as {
      color?: unknown;
      text?: unknown;
    } | null;
    if (!isWindowBackground(parsed?.color)) throw new Error('No colour.');
    return {
      color: parsed.color.toLowerCase(),
      text: isWindowBackground(parsed.text) ? parsed.text.toLowerCase() : DEFAULT_BOOT_TEXT,
    };
  } catch {
    return { color: DEFAULT_BOOT_BACKGROUND, text: DEFAULT_BOOT_TEXT };
  }
}

/** The text of the file for `look`: the text colour is left out while it is the default. */
function fileText(look: BootLook): string {
  const stored = look.text === DEFAULT_BOOT_TEXT ? { color: look.color } : look;
  return `${JSON.stringify(stored)}\n`;
}

const sameLook = (a: BootLook, b: BootLook): boolean => a.color === b.color && a.text === b.text;

/** The colours kept in `file`, read now (a small file, read before the window is made). */
export async function createBootBackground(file: string): Promise<BootBackground> {
  /** The colours in the file (and so the ones in use): they change only once a write has succeeded. */
  let look = await readLook(file);
  /** The colours the last request asked for, written or not yet: what a new request is compared with. */
  let wanted = look;
  /** Saves run one after another. */
  let saving: Promise<void> = Promise.resolve();
  return {
    current: () => look.color,
    currentText: () => look.text,
    remember(color, text) {
      if (!isWindowBackground(color) || (text !== undefined && !isWindowBackground(text))) {
        return Promise.reject(new Error('Not a #rrggbb colour.'));
      }
      const next: BootLook = {
        color: color.toLowerCase(),
        text: text === undefined ? wanted.text : text.toLowerCase(),
      };
      if (sameLook(next, wanted)) return saving;
      wanted = next;
      const save = saving.then(async () => {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFileAtomic(file, fileText(next));
        look = next;
      });
      // A write that failed is no longer what is wanted, so that asking again tries again.
      save.catch(() => {
        if (wanted === next) wanted = look;
      });
      // A failed save does not stop the later ones.
      saving = save.catch(() => {});
      return save;
    },
  };
}
