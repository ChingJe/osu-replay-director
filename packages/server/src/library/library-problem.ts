/**
 * What is wrong with where the library is (`LibraryProblem`), asked when the page wants to know
 * and again whenever osu! is found or named elsewhere; and the refusal to write into the folders
 * of the open library that turned out to be osu!'s own, or may be.
 */

import type { LibraryProblem } from '@ord/core';
import type { DataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import { isFolder } from '../fs/is-folder.ts';
import { sameFolder } from '../installs/folder-overlap.ts';
import { brokenLinkIn, hasLinks } from '../installs/library-places.ts';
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
  /** Hears a problem that came or went by itself, without a request that answers it. */
  onProblem?: ((problem: LibraryProblem | null) => void) | undefined;
}

/** Why trying again (`library.openChosen`) changed nothing. */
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
    case 'unknownOsu':
      return new OrdError(
        'WRITE_FAILED',
        `It still cannot be told whether ${place} leads into osu!, so ${problem.open ? 'nothing is saved there' : 'your library was not opened'}.`,
      );
    case 'linkedOsu':
      return new OrdError('WRITE_FAILED', `${place} still is a link into an osu! folder.`);
    default:
      return new OrdError('NOT_FOUND', 'The library folder is still not there.');
  }
}

type Held = LibraryInOsu & { kind: 'own' | 'unknown' };

function isHeld(lies: LibraryInOsu | null): lies is Held {
  return lies?.kind === 'own' || lies?.kind === 'unknown';
}

/** The problem of the open library while the folders `held` are not written. */
function heldProblem(held: Held): LibraryProblem {
  if (held.kind === 'own') return { kind: 'writesOsu', folder: held.folder };
  return { kind: 'unknownOsu', folder: held.folder, why: held.why, open: true };
}

export class LibraryProblems {
  readonly #options: LibraryProblemsOptions;
  readonly #open: () => string;
  readonly #moving: () => boolean;
  /** How folders lie to osu!, asked once until osu! or the library changes. */
  readonly #lies = new Map<string, Promise<LibraryInOsu | null>>();
  /** The folders of the open library that are osu!'s own, or may be: nothing is written there. */
  #held: Held | null = null;
  /** The look at the open library that is under way. */
  #looking: Promise<void> | null = null;
  /** What the page was last told, as JSON. */
  #told = '';

  /** `open`: the library folder in use; `moving`: whether another one is being opened. */
  constructor(options: LibraryProblemsOptions, open: () => string, moving: () => boolean) {
    this.#options = options;
    this.#open = open;
    this.#moving = moving;
  }

  /** See `LibraryLocation.problem`. */
  async current(): Promise<LibraryProblem | null> {
    const problem = await this.#find();
    this.#told = JSON.stringify(problem);
    return problem;
  }

  /** Whether nothing stands against writing into the folder `place` of the open library. */
  async writable(place: keyof DataPaths): Promise<boolean> {
    await this.#looked();
    return this.#held?.places.includes(place) !== true;
  }

  /** WRITE_FAILED when one of the folders `places` of the open library is osu!'s own, or may be. */
  async refuseWrites(places: readonly (keyof DataPaths)[]): Promise<void> {
    await this.#looked();
    const held = this.#held;
    if (held === null || !places.some((place) => held.places.includes(place))) return;
    throw new OrdError(
      'WRITE_FAILED',
      held.kind === 'own'
        ? `${held.folder} leads into osu!’s own files, where nothing is ever written, so nothing was changed.`
        : `It cannot be told now whether ${held.folder} leads into osu!, so nothing was changed. The library screen says what to do.`,
    );
  }

  /** The look under way has ended; one at a library without links stands in the way of nothing. */
  async #looked(): Promise<void> {
    while (this.#looking !== null && (await hasLinks(this.#open()))) await this.#looking;
  }

  /** The folders of osu! changed: looks again at how the open library lies to them. */
  async osuChanged(): Promise<void> {
    if (!(await this.#look(() => !this.#moving()))) return;
    const told = this.#told;
    const problem = await this.current();
    if (this.#told !== told) this.#options.onProblem?.(problem);
  }

  /** The library may be another, or the links in it changed: asks everything again. */
  async lookAgain(): Promise<LibraryProblem | null> {
    await this.#look(() => true);
    await this.#looked();
    return this.#find();
  }

  /**
   * Looks at how the open library lies to osu!, asking everything anew. False when that no longer
   * counts: another look began meanwhile, or `counts` says so (a move or switch that began
   * meanwhile looks for itself when it ends).
   */
  async #look(counts: () => boolean): Promise<boolean> {
    this.#lies.clear();
    let taken = false;
    const look = this.#inOsu(this.#open()).then((lies) => {
      if (this.#looking !== ended || !counts()) return;
      this.#take(lies);
      taken = true;
    });
    const ended = look.finally(() => {
      if (this.#looking === ended) this.#looking = null;
    });
    this.#looking = ended;
    await ended;
    return taken;
  }

  #take(lies: LibraryInOsu | null): void {
    if (lies?.kind === 'unknown' && this.#held?.kind === 'own') {
      // What was found before still counts.
      const places = [...new Set([...this.#held.places, ...lies.places])];
      this.#held = { ...this.#held, places };
    } else this.#held = isHeld(lies) ? lies : null;
  }

  async #find(): Promise<LibraryProblem | null> {
    if (this.#held !== null) return heldProblem(this.#held);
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
    if (isHeld(lies)) {
      this.#take(lies);
      return heldProblem(lies);
    }
    if (lies?.kind !== 'inside') return null;
    return { kind: lies.folder === open ? 'insideOsu' : 'linkedOsu', folder: lies.folder };
  }

  /** Why the library chosen, whose folder `dir` is there, is not the one open. */
  async #whyNotOpen(dir: string): Promise<LibraryProblem> {
    const broken = await brokenLinkIn(dir);
    if (broken !== null) return { kind: 'missing', folder: broken };
    const lies = await this.#inOsu(dir);
    if (lies?.kind === 'own') return { kind: 'osuData', folder: lies.folder };
    if (lies?.kind === 'unknown') {
      return { kind: 'unknownOsu', folder: lies.folder, why: lies.why, open: false };
    }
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
