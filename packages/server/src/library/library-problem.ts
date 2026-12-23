import type { LibraryProblem } from '@ord/core';
import { dataPaths } from '../data-dir.ts';
import type { DataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import { isFolder } from '../fs/is-folder.ts';
import { isLink, requireReachable } from '../fs/reachable.ts';
import { sameFolder } from '../installs/folder-overlap.ts';
import { CLEAR_OF_OSU } from '../installs/osu-folders.ts';
import { libraryPlaces } from '../installs/library-places.ts';
import type { LibraryLook } from '../installs/osu-folders.ts';
import { whyClosed } from './library-entry.ts';
import type { EntryOptions } from './library-entry.ts';
import { readChoice } from './library-setting.ts';

export interface LibraryProblemsOptions extends EntryOptions {
  onProblem?: ((problem: LibraryProblem | null) => void) | undefined;
}

export function stillError(problem: LibraryProblem): OrdError {
  const place = 'folder' in problem ? problem.folder : problem.file;
  switch (problem.kind) {
    case 'osuData':
      return new OrdError(
        'WRITE_FAILED',
        `${place} still leads into osu!’s own files, so your library was not opened.`,
      );
    case 'writesOsu':
      return new OrdError(
        'WRITE_FAILED',
        `${place} still leads into osu!’s own files, so nothing is saved there.`,
      );
    case 'noAnswer':
      return new OrdError(
        'WRITE_FAILED',
        `The place that ${place} leads to still does not answer, so your library was not opened.`,
      );
    case 'unconfirmed':
      return new OrdError('CANCELLED', `${place} was not confirmed, so your library stays closed.`);
    case 'folderAway':
      return new OrdError(
        'NOT_FOUND',
        `${place} still leads to ${problem.place}, which is not there.`,
      );
    default:
      return new OrdError('NOT_FOUND', 'The library folder is still not there.');
  }
}

async function folderAway(library: string): Promise<LibraryProblem | null> {
  const away = (await libraryPlaces(library)).find(({ state }) => state !== 'there');
  return away === undefined ? null : { kind: 'folderAway', folder: away.folder, place: away.real };
}

export class LibraryProblems {
  readonly #options: LibraryProblemsOptions;
  readonly #open: () => string;
  readonly #moving: () => boolean;
  readonly #looks = new Map<string, Promise<LibraryLook>>();
  /** Folders of the open library that are osu!'s: nothing is written there. */
  #own: LibraryLook['own'] = null;
  #looking: Promise<void> = Promise.resolve();
  #told = '';

  constructor(options: LibraryProblemsOptions, open: () => string, moving: () => boolean) {
    this.#options = options;
    this.#open = open;
    this.#moving = moving;
  }

  async current(): Promise<LibraryProblem | null> {
    const problem = await this.#find();
    this.#told = JSON.stringify(problem);
    return problem;
  }

  writable(place: keyof DataPaths): Promise<boolean> {
    return this.refuseWrites([place]).then(
      () => true,
      () => false,
    );
  }

  async refuseWrites(places: readonly (keyof DataPaths)[]): Promise<void> {
    const own = this.#own;
    if (own !== null && places.some((place) => own.places.includes(place))) {
      throw new OrdError(
        'WRITE_FAILED',
        `${own.folder} leads into osu!’s own files, where nothing is ever written, so nothing was changed.`,
      );
    }
    const paths = dataPaths(this.#open());
    for (const place of places) {
      const folder = paths[place];
      if (!(await isLink(folder))) continue;
      await requireReachable(folder, `The library folder ${folder}`, 'nothing was changed');
    }
  }

  /** With `again`, folders that were osu!'s are written again when they no longer are. */
  async osuChanged(again = false): Promise<void> {
    await this.#look(again);
    if (this.#moving()) return;
    const told = this.#told;
    const problem = await this.current();
    if (this.#told !== told) this.#options.onProblem?.(problem);
  }

  async lookAgain(): Promise<LibraryProblem | null> {
    await this.#look(true);
    return this.#find();
  }

  /** One after the other, so that the last one asked for has the last word. */
  #look(again: boolean): Promise<void> {
    const look = this.#looking.then(async () => {
      this.#looks.clear();
      const { own } = await this.#inOsu(this.#open());
      if (own !== null || again) this.#own = own;
    });
    this.#looking = look.catch(() => {});
    return look;
  }

  async #find(): Promise<LibraryProblem | null> {
    if (this.#own !== null) return { kind: 'writesOsu', folder: this.#own.folder };
    const { defaultDir, fixed, settingsFile } = this.#options;
    const open = this.#open();
    if (fixed) return folderAway(open);
    if (await sameFolder(open, defaultDir).catch(() => false)) {
      const choice = await readChoice(settingsFile);
      if (!('dir' in choice)) return choice.problem;
      const { dir } = choice;
      // First of all whether it is there: a share that is not takes long over every question.
      if (dir !== null && !(await isFolder(dir))) return { kind: 'missing', folder: dir };
      if (dir !== null && !(await sameFolder(dir, defaultDir).catch(() => false))) {
        // Not asked again for every notice: a drive may take its whole time over each answer.
        const { memory } = this.#options;
        if (memory.passedOver?.dir !== dir) {
          const closed = await whyClosed(dir, this.#options);
          if (closed === null) return { kind: 'missing', folder: dir };
          memory.passedOver = { dir, closed };
        }
        const { kind, folder } = memory.passedOver.closed;
        return { kind, folder };
      }
    }
    const away = await folderAway(open);
    if (away !== null) return away;
    const { own, inside } = await this.#inOsu(open);
    if (own !== null) {
      this.#own = own;
      return { kind: 'writesOsu', folder: own.folder };
    }
    return inside ? { kind: 'insideOsu', folder: open } : null;
  }

  #inOsu(library: string): Promise<LibraryLook> {
    let look = this.#looks.get(library);
    if (look === undefined) {
      const { lookForOsu = async () => CLEAR_OF_OSU } = this.#options;
      look = libraryPlaces(library).then(lookForOsu);
      this.#looks.set(library, look);
      look.catch(() => this.#looks.delete(library));
    }
    return look;
  }
}
