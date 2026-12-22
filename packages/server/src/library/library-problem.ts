/**
 * What is wrong with where the library is (`LibraryProblem`).
 */

import type { LibraryProblem } from '@ord/core';
import { OrdError } from '../errors.ts';
import { isFolder } from '../fs/is-folder.ts';
import { sameFolder } from '../installs/folder-overlap.ts';
import { brokenLinkIn } from '../installs/library-places.ts';
import type { LibraryInOsu } from '../installs/osu-folders.ts';
import { readChoice } from './library-setting.ts';

export interface LibraryProblemsOptions {
  /** `app-settings.json`. */
  settingsFile: string;
  /** The folder used when the user chose none. */
  defaultDir: string;
  /** The folder is fixed by `ORD_DATA_DIR`. */
  fixed: boolean;
  /** How a library folder lies to osu! (`OsuFolders.libraryIn`); clear of it when absent. */
  libraryInOsu?: ((folder: string) => Promise<LibraryInOsu | null>) | undefined;
}

/** Why trying again (`library.openChosen`) changed nothing. */
export function stillError({ kind, ...what }: LibraryProblem): OrdError {
  const place = 'folder' in what ? what.folder : what.file;
  switch (kind) {
    case 'osuData':
      return new OrdError(
        'WRITE_FAILED',
        `${place} still leads into osu!’s own files, so your library was not opened.`,
      );
    case 'unknownOsu':
      return new OrdError(
        'WRITE_FAILED',
        `It still cannot be told whether ${place} leads into osu!, so your library was not opened.`,
      );
    case 'linkedOsu':
      return new OrdError('WRITE_FAILED', `${place} still is a link into an osu! folder.`);
    default:
      return new OrdError('NOT_FOUND', 'The library folder is still not there.');
  }
}

export class LibraryProblems {
  readonly #options: LibraryProblemsOptions;
  readonly #open: () => string;
  /** How folders lie to osu!, asked once until the library changes. */
  readonly #lies = new Map<string, Promise<LibraryInOsu | null>>();
  /** `open`: the library folder in use. */
  constructor(options: LibraryProblemsOptions, open: () => string) {
    this.#options = options;
    this.#open = open;
  }

  /** See `LibraryLocation.problem`. */
  async current(): Promise<LibraryProblem | null> {
    return this.#find();
  }

  /** The library may be another, or the links in it changed: asks everything again. */
  async lookAgain(): Promise<LibraryProblem | null> {
    this.#lies.clear();
    return this.#find();
  }

  async #find(): Promise<LibraryProblem | null> {
    const { defaultDir, fixed, settingsFile } = this.#options;
    if (fixed) return null;
    const open = this.#open();
    if (await sameFolder(open, defaultDir).catch(() => false)) {
      const choice = await readChoice(settingsFile);
      if (!('dir' in choice)) return choice.problem;
      const { dir } = choice;
      // First of all whether it is there: a share that is not takes long over every question.
      if (dir !== null && !(await isFolder(dir))) return { kind: 'missing', folder: dir };
      if (dir !== null && !(await sameFolder(dir, defaultDir).catch(() => false))) {
        return this.#whyNotOpen(dir);
      }
    }
    const lies = await this.#inOsu(open);
    if (lies?.kind !== 'inside') return null;
    return { kind: lies.folder === open ? 'insideOsu' : 'linkedOsu', folder: lies.folder };
  }

  /** Why the library chosen, whose folder `dir` is there, is not the one open. */
  async #whyNotOpen(dir: string): Promise<LibraryProblem> {
    const broken = await brokenLinkIn(dir);
    if (broken !== null) return { kind: 'missing', folder: broken };
    const lies = await this.#inOsu(dir);
    if (lies?.kind === 'own') return { kind: 'osuData', folder: lies.folder };
    if (lies?.kind === 'unknown') return { kind: 'unknownOsu', folder: lies.folder };
    return { kind: 'missing', folder: dir };
  }

  #inOsu(folder: string): Promise<LibraryInOsu | null> {
    let answer = this.#lies.get(folder);
    if (answer === undefined) {
      answer = this.#options.libraryInOsu?.(folder) ?? Promise.resolve(null);
      this.#lies.set(folder, answer);
      answer.catch(() => this.#lies.delete(folder));
    }
    return answer;
  }
}
