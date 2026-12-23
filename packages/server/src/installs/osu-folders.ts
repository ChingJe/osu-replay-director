import path from 'node:path';
import { CHOOSE_OSU_AGAIN } from '@ord/core';
import { dataPaths } from '../data-dir.ts';
import type { DataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import { folderContains } from '../inside.ts';
import { allOsuFolders, looksLikeOsu, nodeDetectHost, osuDataFolders } from './detect.ts';
import type { DetectHost } from './detect.ts';
import {
  caseInsensitiveAt,
  defaultCaseInsensitive,
  insideAny,
  overlapsAny,
  realPathOf,
  realPathOrGiven,
} from './folder-overlap.ts';
import { knownSongsHolding, knownSongsText, songsWithin } from './known-songs.ts';
import type { OsuWithin } from './known-songs.ts';
import type { LibraryPlace } from './library-places.ts';
import { Questions } from './questions.ts';
import type { Ask } from './questions.ts';
import {
  LOCAL_SOURCES_FILE,
  defaultLocalSourceSettings,
  newerSources,
  readLocalSourceSettings,
} from './settings.ts';
import type { LocalSourceSettings } from './settings.ts';

export interface LibraryLook {
  /** Folders of the library that lie among osu!'s own files, `folder` being the first. */
  own: { folder: string; places: readonly (keyof DataPaths)[] } | null;
  /** The library is a folder of its own within osu!'s. */
  inside: boolean;
  outward: readonly LibraryPlace[];
  /** The Songs folder found before (see `LocalSourceSettings`) that `own` or `inside` is about. */
  songs?: string;
}

export const CLEAR_OF_OSU: LibraryLook = { own: null, inside: false, outward: [] };

export interface KnownOsu {
  settings: LocalSourceSettings;
  read?: readonly string[];
}

export class OsuFolders {
  readonly #questions = new Questions();
  readonly #host: DetectHost;
  readonly #known: () => Promise<KnownOsu>;

  constructor(host: DetectHost, known: () => Promise<KnownOsu>) {
    this.#host = host;
    this.#known = known;
  }

  async #found(): Promise<string[]> {
    const { settings, read = [] } = await this.#known();
    return [...read, ...(await allOsuFolders(settings, this.#host))];
  }

  async contain(target: string): Promise<boolean> {
    if (await insideAny(await this.#found(), target)) return true;
    return (await this.#insideUnknown(target)) || (await this.knownSongsAt(target)) !== null;
  }

  async overlap(folder: string): Promise<boolean> {
    if (await overlapsAny(await this.#found(), folder)) return true;
    return (await this.#insideUnknown(folder)) || (await this.knownSongsAt(folder)) !== null;
  }

  /** The Songs folder found before that holds `target`. */
  async knownSongsAt(target: string): Promise<string | null> {
    const { knownSongs = [] } = (await this.#known()).settings;
    if (knownSongs.length === 0) return null;
    const real = await realPathOrGiven(target);
    return knownSongsHolding(knownSongs, real, () => caseInsensitiveAt(real));
  }

  /**
   * The folder of osu! that moving the library `library` would take files from: what else is in
   * the library folder stays there, only the application's own folders move. The remembered Songs
   * folders are asked where they lead only when one can be in there (`mayHoldSongs`).
   */
  async foundIn(library: string, mayHoldSongs: boolean): Promise<OsuWithin | null> {
    const { root: _, ...folders } = dataPaths(library);
    const own = Object.values(folders);
    for (const osu of await this.#found()) {
      if ((await insideAny([library], osu)) && (await overlapsAny(own, osu))) {
        return { problem: 'holdsOsu', place: osu };
      }
    }
    if (!mayHoldSongs) return null;
    return songsWithin(own, (await this.#known()).settings.knownSongs ?? []);
  }

  /** Rejects with `NEWER_VERSION` when a newer version wrote what was chosen. */
  async mustChooseAgain(): Promise<boolean> {
    const { stable, lazer, newerFile } = (await this.#known()).settings;
    if (newerFile) throw newerSources();
    return stable.chooseAgain === true || lazer.chooseAgain === true;
  }

  async refuseNewFolder(): Promise<void> {
    if (await this.mustChooseAgain()) throw new OrdError('WRITE_FAILED', CHOOSE_OSU_AGAIN);
  }

  async refuse(target: string): Promise<void> {
    if (!(await this.contain(target))) return;
    const songs = await this.knownSongsAt(target);
    const folder = songs === null ? 'an osu! folder' : knownSongsText(songs);
    throw new OrdError(
      'WRITE_FAILED',
      `Nothing can be saved inside ${folder}. Choose another folder.`,
    );
  }

  /** What is not known of osu! in time counts as not there. */
  async look(places: readonly LibraryPlace[]): Promise<LibraryLook> {
    const ask = this.#questions.round();
    const host = asked(this.#host, ask);
    const [library] = places as readonly [LibraryPlace, ...LibraryPlace[]];
    const outward = places.filter((place) => place.outward);
    // The library's own surroundings first: they answer when a far place does not.
    const folders = new Set<string>();
    for (const place of [library, ...outward]) {
      const osu = await unknownAround(host, place.real);
      if (osu !== null) for (const folder of osuDataFolders(osu)) folders.add(folder);
    }
    const { settings, folders: known } = await this.#search(host);
    for (const folder of known) folders.add(folder);
    const found: string[] = [];
    for (const folder of folders) found.push(await ask(() => realPathOf(folder), folder));
    const ignoresCase = ({ real }: LibraryPlace): Promise<boolean> =>
      ask(() => caseInsensitiveAt(real), defaultCaseInsensitive(process.platform, real));
    const libraryIgnoresCase = await ignoresCase(library);
    const before = new Set<string>();
    for (const place of [library, ...outward]) {
      const songs = await knownSongsHolding(settings.knownSongs ?? [], place.real, () =>
        ignoresCase(place),
      );
      if (songs !== null && !found.includes(songs)) before.add(songs);
    }
    const own: (LibraryPlace & { osu: string })[] = [];
    let inside: string | null = null;
    for (const place of places) {
      const caseInsensitive = place.outward ? await ignoresCase(place) : libraryIgnoresCase;
      for (const osu of [...found, ...before]) {
        if (!folderContains(osu, place.real, caseInsensitive)) continue;
        // An installation's folder also holds what is not osu!'s: only the folders in it are.
        if (
          folderContains(place.real, osu, caseInsensitive) ||
          (place.outward && !(await looksLikeOsu(host, osu)))
        ) {
          own.push({ ...place, osu });
        } else if (place === library) inside ??= osu;
      }
    }
    const [first] = own;
    const about = first?.osu ?? inside;
    const songs = about !== null && before.has(about) ? { songs: about } : {};
    if (first === undefined) return { own: null, inside: inside !== null, outward, ...songs };
    const all = first.name === library.name ? places : own;
    const names = [...new Set(all.map(({ name }) => name))];
    return { own: { folder: first.folder, places: names }, inside: false, outward, ...songs };
  }

  async #search(host: DetectHost): Promise<{ settings: LocalSourceSettings; folders: string[] }> {
    const nothing: KnownOsu = { settings: defaultLocalSourceSettings() };
    const { settings, read = [] } = await this.#known().catch(() => nothing);
    return { settings, folders: [...read, ...(await allOsuFolders(settings, host))] };
  }

  async #insideUnknown(target: string): Promise<boolean> {
    return (await unknownAround(this.#host, await realPathOrGiven(target))) !== null;
  }
}

function asked(host: DetectHost, ask: Ask): DetectHost {
  return {
    ...host,
    kind: (target) => ask(() => host.kind(target), null),
    readText: (target) => ask(() => host.readText(target), null),
    queryRegistry: (key) => ask(() => host.queryRegistry(key), null),
  };
}

async function unknownAround(host: DetectHost, folder: string): Promise<string | null> {
  for (;;) {
    if (await looksLikeOsu(host, folder)) return folder;
    const parent = path.dirname(folder);
    if (parent === folder) return null;
    folder = parent;
  }
}

export function osuFoldersOf(settingsDir: string, pathOverrides: boolean): OsuFolders {
  const host = nodeDetectHost({ pathOverrides });
  const file = path.join(settingsDir, LOCAL_SOURCES_FILE);
  return new OsuFolders(host, async () => ({ settings: await readLocalSourceSettings(file) }));
}
