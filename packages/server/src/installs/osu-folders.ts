/**
 * The rule that nothing is ever written into a folder of osu!, stable or lazer, whether its
 * source is on, off or not chosen. Everything that writes to a place the user can name asks
 * {@link OsuFolders} first.
 */

import path from 'node:path';
import type { DataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import { answerWithin, impatient } from './answer-limit.ts';
import { allOsuFolders, looksLikeOsu, nodeDetectHost, osuDataFolders } from './detect.ts';
import type { DetectHost } from './detect.ts';
import { insideAny, isAny, overlapsAny, realPathOrGiven } from './folder-overlap.ts';
import { libraryPlaces } from './library-places.ts';
import type { LibraryPlace } from './library-places.ts';
import { LOCAL_SOURCES_FILE, readLocalSourceSettings } from './settings.ts';

/** How a library folder lies to osu! (see {@link OsuFolders.libraryIn}). */
export interface LibraryInOsu {
  /**
   * `own`: folders the library keeps its data in are osu!'s own (its `Songs`, say), or links into
   * one, so that the library would write among osu!'s files. `inside`: it is a folder of its own
   * within osu!'s. `unknown`: it has a link that leads out of it, and where osu! is cannot be told.
   */
  kind: 'own' | 'inside' | 'unknown';
  /** The library folder, or the folder in it, that this is so for. */
  folder: string;
  /** With `own`, every folder that is so. */
  places: readonly (keyof DataPaths)[];
}

/** How long each place where osu! may be is given to answer when a library is looked at, ms. */
const ANSWER_LIMIT_MS = 1500;

export class OsuFolders {
  readonly #host: DetectHost;
  readonly #found: (host: DetectHost) => Promise<readonly string[]>;

  /**
   * `found`: the folders of the installations found by the given host, asked each time. When it
   * throws (where osu! is cannot be told), so do the questions, and nothing is written.
   */
  constructor(host: DetectHost, found: (host: DetectHost) => Promise<readonly string[]>) {
    this.#host = host;
    this.#found = found;
  }

  /** Whether the file or folder `target` (it need not exist) is an osu! folder or lies inside one. */
  async contain(target: string): Promise<boolean> {
    return (
      (await insideAny(await this.#found(this.#host), target)) ||
      (await this.#insideUnknown(target))
    );
  }

  /** Whether `folder`, to be filled by the application, is or lies inside an osu! folder, or holds one. */
  async overlap(folder: string): Promise<boolean> {
    return (
      (await overlapsAny(await this.#found(this.#host), folder)) ||
      (await this.#insideUnknown(folder))
    );
  }

  /** A folder of osu! that is, or lies in, `folder`; null when none of those found does. */
  async foundIn(folder: string): Promise<string | null> {
    for (const osu of await this.#found(this.#host)) if (await insideAny([folder], osu)) return osu;
    return null;
  }

  /** WRITE_FAILED when `target` is an osu! folder or lies inside one. */
  async refuse(target: string): Promise<void> {
    if (!(await this.contain(target))) return;
    throw new OrdError(
      'WRITE_FAILED',
      'Nothing can be saved inside an osu! folder. Choose another folder.',
    );
  }

  /**
   * How the library folder `root` (it need not exist) lies to osu!; null when clear of it. An
   * installation that does not answer in time is passed over: a folder of the library, which does
   * answer, is not in it.
   */
  async libraryIn(root: string): Promise<LibraryInOsu | null> {
    const host = impatient(this.#host, ANSWER_LIMIT_MS);
    const places = await libraryPlaces(root);
    const named = await this.#found(host).catch(() => null);
    const answers = await Promise.all(
      (named ?? []).map((folder) => answerWithin(realPathOrGiven(folder), ANSWER_LIMIT_MS)),
    );
    const found = answers.filter((folder) => folder !== null);
    const around = await allAround(host, found, places[0]!.real);
    const own: LibraryPlace[] = [];
    let inside = (await insideAny(around, places[0]!.real)) ? root : null;
    for (const place of places) {
      const osu = place.linked ? await allAround(host, found, place.real) : around;
      if (await isAny(osu, place.real)) own.push(place);
      if (!place.linked) continue;
      for (const one of osu) {
        if (!(await insideAny([one], place.real))) continue;
        // An installation's folder also holds what is not osu!'s: only the folders in it are.
        if (!(await looksLikeOsu(host, one))) own.push(place);
        else inside ??= place.folder;
      }
    }
    if (own.length > 0) {
      const all = own[0]!.name === 'root' ? places : own;
      return { kind: 'own', folder: own[0]!.folder, places: all.map(({ name }) => name) };
    }
    const link = places.find((place) => place.linked);
    if (named === null && link !== undefined) {
      // osu! is known by its files alone then, which do not tell of a Songs folder named by hand.
      return { kind: 'unknown', folder: link.folder, places: [] };
    }
    return inside === null ? null : { kind: 'inside', folder: inside, places: [] };
  }

  /** Whether `target` is in an installation that only its files tell of (a second one, say). */
  async #insideUnknown(target: string): Promise<boolean> {
    return (await unknownAround(this.#host, await realPathOrGiven(target))) !== null;
  }
}

/** The nearest installation around the real path `folder` that its files tell of. */
async function unknownAround(host: DetectHost, folder: string): Promise<string | null> {
  for (;;) {
    if (await looksLikeOsu(host, folder)) return folder;
    const parent = path.dirname(folder);
    if (parent === folder) return null;
    folder = parent;
  }
}

/** The folders of osu! that overlap the real path `place`: of `found`, and of an unknown one. */
async function allAround(
  host: DetectHost,
  found: readonly string[],
  place: string,
): Promise<string[]> {
  const installation = await unknownAround(host, place);
  const all = [...found, ...(installation === null ? [] : osuDataFolders(installation))];
  const overlapping: string[] = [];
  for (const folder of all) if (await overlapsAny([folder], place)) overlapping.push(folder);
  return overlapping;
}

/**
 * The rule for a run without the library (the style commands). `settingsDir`, the application's
 * settings folder, is only read. `pathOverrides`: see {@link nodeDetectHost}.
 */
export function osuFoldersOf(settingsDir: string, pathOverrides: boolean): OsuFolders {
  const host = nodeDetectHost({ pathOverrides });
  const file = path.join(settingsDir, LOCAL_SOURCES_FILE);
  return new OsuFolders(host, async (asked) =>
    allOsuFolders(await readLocalSourceSettings(file), asked),
  );
}
