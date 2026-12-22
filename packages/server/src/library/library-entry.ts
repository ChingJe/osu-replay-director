import path from 'node:path';
import { OrdError } from '../errors.ts';
import { isFolder } from '../fs/is-folder.ts';
import { brokenLinkIn } from '../installs/library-places.ts';
import type { LibraryPlace } from '../installs/library-places.ts';
import type { LibraryLook } from '../installs/osu-folders.ts';
import {
  confirmPlaces,
  isEmptySkeleton,
  readChoice,
  readLibrarySettings,
  restoreAside,
} from './library-setting.ts';

export interface LinkQuestion {
  /** The folders of the library that lead out of it, and where. */
  links: readonly { name: string; place: string }[];
  /** What a no does; `stay`: the library that is open stays. */
  no: 'default' | 'quit' | 'stay';
}

export interface EntryOptions {
  /** `app-settings.json` (see `APP_SETTINGS_FILE`). */
  settingsFile: string;
  /** `resolveDataDir`: the default folder, or the fixed one. */
  defaultDir: string;
  /** The folder is fixed by `ORD_DATA_DIR` (see `isDataDirFixed`). */
  fixed: boolean;
  lookForOsu?: ((library: string) => Promise<LibraryLook>) | undefined;
  /** Absent where nobody can be asked. */
  askLinks?: ((question: LinkQuestion) => Promise<boolean>) | undefined;
  warn: (message: string, error?: unknown) => void;
}

export type Closed =
  | { kind: 'missing' | 'osuData'; folder: string }
  | { kind: 'unconfirmed'; folder: string; places: readonly LibraryPlace[] };

/** A library has links that nobody confirmed, and nobody can be asked. */
export class LinksUnconfirmed extends OrdError {
  constructor(message: string) {
    super('BAD_REQUEST', message);
    this.name = 'LinksUnconfirmed';
  }
}

export function linkTexts(links: LinkQuestion['links']): string[] {
  return links.map(({ name, place }) => `“${name}” in your library leads to ${place}.`);
}

function linksOf(places: readonly LibraryPlace[]): LinkQuestion['links'] {
  return places.map(({ folder, real }) => ({ name: path.basename(folder), place: real }));
}

export function closedText(closed: Closed): string {
  switch (closed.kind) {
    case 'missing':
      return `The library folder ${closed.folder} is a link to a place that is not there. Connect its drive, or replace the link with a folder, then try again.`;
    case 'osuData':
      return `The library folder ${closed.folder} leads into an osu! folder, which is never written to. Copy your files from there into a new folder, put it in place of the link, then try again.`;
    case 'unconfirmed':
      return linkTexts(linksOf(closed.places)).join(' ');
  }
}

/** Null when the library in `root` may be opened. Asks nobody. */
export async function whyClosed(
  root: string,
  { settingsFile, lookForOsu }: EntryOptions,
  confirmedNow: readonly string[] = [],
): Promise<Closed | null> {
  const broken = await brokenLinkIn(root);
  if (broken !== null) return { kind: 'missing', folder: broken };
  if (lookForOsu === undefined) return null;
  const { own, outward } = await lookForOsu(root);
  if (own !== null) return { kind: 'osuData', folder: own.folder };
  if (outward.length === 0) return null;
  const { linkedFolders = [] } = await readLibrarySettings(settingsFile).catch(() => ({
    linkedFolders: [],
  }));
  const confirmed = new Set([...linkedFolders, ...confirmedNow]);
  const places = outward.filter(({ real }) => !confirmed.has(real));
  const [first] = places;
  return first === undefined ? null : { kind: 'unconfirmed', folder: first.folder, places };
}

/** As {@link whyClosed}, but the person is asked about the links nobody confirmed. */
export async function enterLibrary(
  root: string,
  options: EntryOptions,
  no: LinkQuestion['no'],
): Promise<Closed | null> {
  const confirmedNow: string[] = [];
  for (;;) {
    const closed = await whyClosed(root, options, confirmedNow);
    if (closed?.kind !== 'unconfirmed') return closed;
    if (options.askLinks === undefined) {
      throw new LinksUnconfirmed(
        `${closedText(closed)} Open the app once and answer whether that is only for this app, then try again.`,
      );
    }
    const links = linksOf(closed.places);
    if (!(await options.askLinks({ links, no }))) return closed;
    // Looked at again: the question may stay for long, and osu! be found meanwhile.
    const places = links.map(({ place }) => place);
    confirmedNow.push(...places);
    await confirmPlaces(options.settingsFile, places).catch((error: unknown) =>
      options.warn('The answer about the links of the library could not be saved.', error),
    );
  }
}

async function chosenDir({ settingsFile, warn }: EntryOptions): Promise<string | null> {
  const choice = await readChoice(settingsFile);
  if ('dir' in choice) return choice.dir;
  const name = path.basename(settingsFile);
  if (choice.problem.kind === 'damaged') {
    warn(
      `${name} is damaged, so where the library is kept is not known; the default folder is used.`,
    );
  } else {
    warn(`${name} cannot be read, so the default library folder is used.`, choice.error);
  }
  return null;
}

async function isThere(folder: string, warn: EntryOptions['warn']): Promise<boolean> {
  if (!(await isFolder(folder))) return restoreAside(folder, warn, false);
  // Only the empty folders a library makes when it opens, while the library itself is aside
  // (a run opened the folder after a move failed): the library is renamed back in their place.
  if (await isEmptySkeleton(folder)) await restoreAside(folder, warn, true);
  return true;
}

/**
 * The library folder to open: the fixed one, the one the settings name, or the default. `open` is
 * the one open now.
 *
 * A folder the settings name (or the default one) that is missing while a move's renamed-aside
 * copy of it is beside it (the application ended while a failed move was being undone) is
 * renamed back first, also in place of the empty folders a library makes when it opens.
 *
 * The folder the settings name is passed over for the default one, with the setting kept, when it
 * is not there (a drive that is not connected, say; it is not created) and when it is closed (see
 * {@link enterLibrary}). Nothing stands in for the default folder and the fixed one: this throws
 * when they are closed, CANCELLED after a no. A settings file that is damaged or cannot be read is
 * logged, and the default folder is used.
 */
export async function resolveLibraryDir(options: EntryOptions, open?: string): Promise<string> {
  const { defaultDir, fixed, warn } = options;
  if (fixed) {
    const closed = await whyClosed(defaultDir, options);
    if (closed === null) return defaultDir;
    if (closed.kind !== 'unconfirmed') throw new OrdError('WRITE_FAILED', closedText(closed));
    throw new LinksUnconfirmed(
      `The library ORD_DATA_DIR names is not opened. ${closedText(closed)} Start the app without ORD_DATA_DIR and choose this library in the settings once, then try again.`,
    );
  }
  const chosen = await chosenDir(options);
  if (chosen === null || chosen === defaultDir) {
    await isThere(defaultDir, warn);
  } else if (await isThere(chosen, warn)) {
    const closed = await enterLibrary(chosen, options, open === defaultDir ? 'stay' : 'default');
    if (closed === null) return chosen;
    const why = closedText(closed);
    warn(`The library chosen in the settings is not opened; the default one is used: ${why}`);
  } else {
    warn('The library folder chosen in the settings is missing; the default one is used.');
  }
  const closed = await enterLibrary(defaultDir, options, 'quit');
  if (closed === null) return defaultDir;
  throw new OrdError(
    closed.kind === 'unconfirmed' ? 'CANCELLED' : 'WRITE_FAILED',
    closedText(closed),
  );
}
