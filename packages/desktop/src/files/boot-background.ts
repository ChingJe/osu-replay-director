// The window's colours from the last run, shown before the page has read its settings. `color` and
// `text` at the top of the file are the look shown last: an older version reads only them.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isWindowBackground } from '@ord/core';
import { writeFileAtomic } from '@ord/server';

export const BOOT_BACKGROUND_FILE = 'boot-background.json';

export const DEFAULT_BOOT_BACKGROUND = '#15151c';

/** The text colour used until a run has kept one (the loading page's own grey). */
export const DEFAULT_BOOT_TEXT = '#93939d';

/** The two looks of the System mode, as the page sends them (the text left out for the default one). */
export interface SystemLooks {
  readonly dark: { readonly color: string; readonly text?: string };
  readonly light: { readonly color: string; readonly text?: string };
}

export interface BootBackground {
  current(): string;
  currentText(): string;
  /**
   * Keeps `color` (`#rrggbb`) and `text` (the default text when left out), and under the System
   * mode both looks, for the next start; nothing is written when it is all what is already kept.
   */
  remember(color: string, text?: string, system?: SystemLooks): Promise<void>;
}

interface BootLook {
  readonly color: string;
  readonly text: string;
}

interface Kept {
  readonly look: BootLook;
  /** Both looks while the mode is System; null otherwise. */
  readonly system: { readonly dark: BootLook; readonly light: BootLook } | null;
}

const DEFAULT_KEPT: Kept = {
  look: { color: DEFAULT_BOOT_BACKGROUND, text: DEFAULT_BOOT_TEXT },
  system: null,
};

/** The look `value` says (`color`, and `text` when it is a colour), or null when it has no colour. */
function lookOf(value: unknown): BootLook | null {
  if (typeof value !== 'object' || value === null) return null;
  const { color, text } = value as { color?: unknown; text?: unknown };
  if (!isWindowBackground(color)) return null;
  return {
    color: color.toLowerCase(),
    text: isWindowBackground(text) ? text.toLowerCase() : DEFAULT_BOOT_TEXT,
  };
}

/** What `file` keeps; the defaults when it is missing or not of the expected form. */
async function readKept(file: string): Promise<Kept> {
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8')) as { system?: unknown } | null;
    const look = lookOf(parsed);
    if (look === null) return DEFAULT_KEPT;
    const system = (parsed as { system?: { dark?: unknown; light?: unknown } }).system;
    const dark = lookOf(system?.dark);
    const light = lookOf(system?.light);
    return { look, system: dark !== null && light !== null ? { dark, light } : null };
  } catch {
    return DEFAULT_KEPT;
  }
}

function stored(look: BootLook): { color: string; text?: string } {
  return look.text === DEFAULT_BOOT_TEXT ? { color: look.color } : { ...look };
}

function fileText(kept: Kept): string {
  const body =
    kept.system === null
      ? stored(kept.look)
      : {
          ...stored(kept.look),
          system: { dark: stored(kept.system.dark), light: stored(kept.system.light) },
        };
  return `${JSON.stringify(body)}\n`;
}

const sameLook = (a: BootLook, b: BootLook): boolean => a.color === b.color && a.text === b.text;

const sameKept = (a: Kept, b: Kept): boolean =>
  sameLook(a.look, b.look) &&
  (a.system === null
    ? b.system === null
    : b.system !== null &&
      sameLook(a.system.dark, b.system.dark) &&
      sameLook(a.system.light, b.system.light));

function sentLook(color: string, text: string | undefined): BootLook {
  return {
    color: color.toLowerCase(),
    text: text === undefined ? DEFAULT_BOOT_TEXT : text.toLowerCase(),
  };
}

export async function createBootBackground(
  file: string,
  isDark: () => boolean = () => true,
): Promise<BootBackground> {
  /** What the file holds (and so what is in use): it changes only once a write has succeeded. */
  let kept = await readKept(file);
  /** What the last request asked for, written or not yet: what a new request is compared with. */
  let wanted = kept;
  let saving: Promise<void> = Promise.resolve();
  const shown = (): BootLook =>
    kept.system === null ? kept.look : isDark() ? kept.system.dark : kept.system.light;
  return {
    current: () => shown().color,
    currentText: () => shown().text,
    remember(color, text, system) {
      const valid = (look: { color: string; text?: string | undefined }): boolean =>
        isWindowBackground(look.color) &&
        (look.text === undefined || isWindowBackground(look.text));
      if (
        !valid({ color, text }) ||
        (system !== undefined && !(valid(system.dark) && valid(system.light)))
      ) {
        return Promise.reject(new Error('Not a #rrggbb colour.'));
      }
      const next: Kept = {
        look: sentLook(color, text),
        system:
          system === undefined
            ? null
            : {
                dark: sentLook(system.dark.color, system.dark.text),
                light: sentLook(system.light.color, system.light.text),
              },
      };
      if (sameKept(next, wanted)) return saving;
      wanted = next;
      const save = saving.then(async () => {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFileAtomic(file, fileText(next));
        kept = next;
      });
      // A write that failed is no longer what is wanted, so that asking again tries again.
      save.catch(() => {
        if (wanted === next) wanted = kept;
      });
      // A failed save does not stop the later ones.
      saving = save.catch(() => {});
      return save;
    },
  };
}
