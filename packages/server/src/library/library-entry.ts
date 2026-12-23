import path from 'node:path';
import { partFolders } from './move-record.ts';
import { OrdError } from '../errors.ts';
import { isFolder } from '../fs/is-folder.ts';
import { knownSongsText } from '../installs/known-songs.ts';
import { brokenLinkIn, libraryPlaces } from '../installs/library-places.ts';
import type { LibraryPlace, TellWait } from '../installs/library-places.ts';
import type { LibraryLook } from '../installs/osu-folders.ts';
import {
  confirmPlaces,
  isEmptySkeleton,
  readChoice,
  readLibrarySettings,
  restoreAside,
} from './library-setting.ts';

export interface LinkQuestion {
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
  lookForOsu?: ((places: readonly LibraryPlace[]) => Promise<LibraryLook>) | undefined;
  /** Absent where nobody can be asked. */
  askLinks?: ((question: LinkQuestion) => Promise<boolean>) | undefined;
  tellWait?: TellWait | undefined;
  memory: EntryMemory;
  warn: (message: string, error?: unknown) => void;
}

export interface EntryMemory {
  /** Confirmed in this run: the file may not have taken it yet (damaged, or not to be written). */
  confirmed: string[];
  /** Why the library that the settings name was not opened, at the last try. */
  passedOver: { dir: string; closed: Closed } | null;
}

export type Closed =
  | { kind: 'missing' | 'noAnswer'; folder: string }
  | { kind: 'osuData'; folder: string; songs?: string | undefined }
  | { kind: 'unconfirmed'; folder: string; places: readonly LibraryPlace[] };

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
    case 'noAnswer':
      return `The library folder ${closed.folder} is a link to a place that did not answer within 30 seconds. Wait until its drive is ready, connect it, or replace the link with a folder, then try again.`;
    case 'osuData':
      return `The library folder ${closed.folder} leads into ${closed.songs === undefined ? 'an osu! folder' : knownSongsText(closed.songs)}, which is never written to. Copy your files from there into a new folder, put it in place of the link, then try again.`;
    case 'unconfirmed':
      return linkTexts(linksOf(closed.places)).join(' ');
  }
}

/** Null when the library in `root` may be opened. Asks nobody. */
export async function whyClosed(
  root: string,
  { settingsFile, lookForOsu, tellWait, memory }: EntryOptions,
): Promise<Closed | null> {
  const all = await libraryPlaces(root, tellWait);
  const broken = brokenLinkIn(all);
  if (broken !== undefined) {
    return { kind: broken.state === 'missing' ? 'missing' : 'noAnswer', folder: broken.folder };
  }
  if (lookForOsu === undefined) return null;
  const { own, outward, songs } = await lookForOsu(all);
  if (own !== null) return { kind: 'osuData', folder: own.folder, songs };
  if (outward.length === 0) return null;
  const { linkedFolders = [] } = await readLibrarySettings(settingsFile).catch(() => ({
    linkedFolders: [],
  }));
  const confirmed = new Set([...linkedFolders, ...memory.confirmed]);
  const places = outward.filter(({ real }) => !confirmed.has(real));
  const [first] = places;
  return first === undefined ? null : { kind: 'unconfirmed', folder: first.folder, places };
}

export async function enterLibrary(
  root: string,
  options: EntryOptions,
  no: LinkQuestion['no'],
): Promise<Closed | null> {
  for (;;) {
    const closed = await whyClosed(root, options);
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
    options.memory.confirmed.push(...places);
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
  } else if (choice.problem.kind === 'newer') {
    warn(`${name} was made by a newer version, so the default library folder is used.`);
  } else {
    warn(`${name} cannot be read, so the default library folder is used.`, choice.error);
  }
  return null;
}

async function isThere(folder: string, { settingsFile, warn }: EntryOptions): Promise<boolean> {
  const restore = async (replaceSkeleton: boolean) =>
    restoreAside(folder, warn, replaceSkeleton, await partFolders(settingsFile, warn));
  if (!(await isFolder(folder))) return restore(false);
  // Only the empty folders a library makes when it opens, while the library itself is aside
  // (a run opened the folder after a move failed): the library is renamed back in their place.
  if (await isEmptySkeleton(folder)) await restore(true);
  return true;
}

/**
 * The library folder to open: the fixed one, the one the settings name, or the default. `open` is
 * the one open now.
 *
 * A folder the settings name (or the default one) that is missing while a move's renamed-aside
 * copy of it is beside it (the application ended while a failed move was being undone) is
 * renamed back first, also in place of the empty folders a library makes when it opens; not one
 * that holds only a part of a library.
 *
 * The folder the settings name is passed over for the default one, with the setting kept, when it
 * is not there (a drive that is not connected, say; it is not created) and when it is closed (see
 * {@link enterLibrary}). Nothing stands in for the default folder and the fixed one: this throws
 * when they are closed, CANCELLED after a no. A settings file that is damaged, of
 * a newer version or cannot be read is logged, and the default folder is used.
 */
export async function resolveLibraryDir(options: EntryOptions, open?: string): Promise<string> {
  const { defaultDir, fixed, memory, warn } = options;
  memory.passedOver = null;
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
    await isThere(defaultDir, options);
  } else if (await isThere(chosen, options)) {
    const closed = await enterLibrary(chosen, options, open === defaultDir ? 'stay' : 'default');
    if (closed === null) return chosen;
    memory.passedOver = { dir: chosen, closed };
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
