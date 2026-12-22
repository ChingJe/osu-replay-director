/**
 * The rule that nothing is ever written into a folder of osu!, stable or lazer, whether its
 * source is on, off or not chosen. Everything that writes to a place the user can name asks
 * {@link OsuFolders} first.
 */

import path from 'node:path';
import { OrdError } from '../errors.ts';
import { allOsuFolders, looksLikeOsu, nodeDetectHost, osuDataFolders } from './detect.ts';
import type { DetectHost } from './detect.ts';
import { insideAny, isAny, overlapsAny, realPathOrGiven } from './folder-overlap.ts';
import { libraryPlaces } from './library-places.ts';
import { LOCAL_SOURCES_FILE, readLocalSourceSettings } from './settings.ts';

/** How a library folder lies to osu! (see {@link OsuFolders.libraryIn}). */
export interface LibraryInOsu {
  /**
   * `own`: a folder the library keeps its data in is one of osu!'s own (its `Songs`, say), or a
   * link into one, so that the library would write among osu!'s files. `inside`: it is a folder of
   * its own within osu!'s.
   */
  kind: 'own' | 'inside';
  /** The library folder, or the folder in it, that this is so for. */
  folder: string;
}

export class OsuFolders {
  readonly #host: DetectHost;
  readonly #found: () => Promise<readonly string[]>;

  /**
   * `found`: the folders of the installations found on the machine, asked each time. When it
   * throws (where osu! is cannot be told), so do the questions, and nothing is written.
   */
  constructor(host: DetectHost, found: () => Promise<readonly string[]>) {
    this.#host = host;
    this.#found = found;
  }

  /** Whether the file or folder `target` (it need not exist) is an osu! folder or lies inside one. */
  async contain(target: string): Promise<boolean> {
    return (await insideAny(await this.#found(), target)) || (await this.#insideUnknown(target));
  }

  /** Whether `folder`, to be filled by the application, is or lies inside an osu! folder, or holds one. */
  async overlap(folder: string): Promise<boolean> {
    return (await overlapsAny(await this.#found(), folder)) || (await this.#insideUnknown(folder));
  }

  /** A folder of osu! that is, or lies in, `folder`; null when none of those found does. */
  async foundIn(folder: string): Promise<string | null> {
    for (const osu of await this.#found()) if (await insideAny([folder], osu)) return osu;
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

  /** How the library folder `root` (it need not exist) lies to osu!; null when clear of it. */
  async libraryIn(root: string): Promise<LibraryInOsu | null> {
    // Without the settings, osu! is still known by its files.
    const found = await this.#found().catch(() => []);
    const [library, ...folders] = await libraryPlaces(root);
    const around = await this.#allAround(found, library!.real);
    if (await isAny(around, library!.real)) return { kind: 'own', folder: root };
    let inside = (await insideAny(around, library!.real)) ? root : null;
    for (const { folder, real, linked } of folders) {
      const osu = linked ? await this.#allAround(found, real) : around;
      if (await isAny(osu, real)) return { kind: 'own', folder };
      if (!linked) continue;
      for (const one of osu) {
        if (!(await insideAny([one], real))) continue;
        // An installation's folder also holds what is not osu!'s: only the folders in it are.
        if (!(await looksLikeOsu(this.#host, one))) return { kind: 'own', folder };
        inside ??= folder;
      }
    }
    return inside === null ? null : { kind: 'inside', folder: inside };
  }

  /** The folders of osu! that overlap the real path `place`, of an unknown installation too. */
  async #allAround(found: readonly string[], place: string): Promise<string[]> {
    const installation = await this.#unknownAround(place);
    const all = [...found, ...(installation === null ? [] : osuDataFolders(installation))];
    const overlapping: string[] = [];
    for (const folder of all) if (await overlapsAny([folder], place)) overlapping.push(folder);
    return overlapping;
  }

  /** Whether `target` is in an installation that only its files tell of (a second one, say). */
  async #insideUnknown(target: string): Promise<boolean> {
    return (await this.#unknownAround(await realPathOrGiven(target))) !== null;
  }

  /** The nearest installation around the real path `folder` that its files tell of. */
  async #unknownAround(folder: string): Promise<string | null> {
    for (;;) {
      if (await looksLikeOsu(this.#host, folder)) return folder;
      const parent = path.dirname(folder);
      if (parent === folder) return null;
      folder = parent;
    }
  }
}

/**
 * The rule for a run without the library (the style commands). `settingsDir`, the application's
 * settings folder, is only read. `pathOverrides`: see {@link nodeDetectHost}.
 */
export function osuFoldersOf(settingsDir: string, pathOverrides: boolean): OsuFolders {
  const host = nodeDetectHost({ pathOverrides });
  const file = path.join(settingsDir, LOCAL_SOURCES_FILE);
  return new OsuFolders(host, async () => allOsuFolders(await readLocalSourceSettings(file), host));
}
