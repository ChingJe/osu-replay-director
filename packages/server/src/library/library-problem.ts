import type { LibraryProblem } from '@ord/core';
import type { DataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import { isFolder } from '../fs/is-folder.ts';
import { sameFolder } from '../installs/folder-overlap.ts';
import { brokenLinkIn, hasLinks } from '../installs/library-places.ts';
import type { LibraryInOsu } from '../installs/osu-folders.ts';
import { readChoice } from './library-setting.ts';

export interface LibraryProblemsOptions {
  settingsFile: string;
  defaultDir: string;
  fixed: boolean;
  libraryInOsu?: ((folder: string) => Promise<LibraryInOsu | null>) | undefined;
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

function heldProblem(held: Held): LibraryProblem {
  if (held.kind === 'own') return { kind: 'writesOsu', folder: held.folder };
  return { kind: 'unknownOsu', folder: held.folder, why: held.why, open: true };
}

export class LibraryProblems {
  readonly #options: LibraryProblemsOptions;
  readonly #open: () => string;
  readonly #moving: () => boolean;
  readonly #lies = new Map<string, Promise<LibraryInOsu | null>>();
  #held: Held | null = null;
  #looking: Promise<void> | null = null;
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

  async writable(place: keyof DataPaths): Promise<boolean> {
    await this.#looked();
    return this.#held?.places.includes(place) !== true;
  }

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

  /** Nothing waits at a library without links. */
  async #looked(): Promise<void> {
    while (this.#looking !== null && (await hasLinks(this.#open()))) await this.#looking;
  }

  async osuChanged(): Promise<void> {
    if (!(await this.#look(() => !this.#moving()))) return;
    const told = this.#told;
    const problem = await this.current();
    if (this.#told !== told) this.#options.onProblem?.(problem);
  }

  async lookAgain(): Promise<LibraryProblem | null> {
    await this.#look(() => true);
    await this.#looked();
    return this.#find();
  }

  /** False when another look began meanwhile, or `counts` says that this one no longer counts. */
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
