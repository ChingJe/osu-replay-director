import path from 'node:path';
import type { OsuDoubt } from '@ord/core';
import type { DataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import { folderContains } from '../inside.ts';
import {
  allOsuFolders,
  forgiving,
  looksLikeOsu,
  nodeDetectHost,
  osuDataFolders,
} from './detect.ts';
import type { DetectHost } from './detect.ts';
import {
  caseInsensitiveAt,
  defaultCaseInsensitive,
  insideAny,
  overlapsAny,
  realPathOf,
  realPathOrGiven,
} from './folder-overlap.ts';
import { Inquiry } from './inquiry.ts';
import { hasLinks, libraryPlaces } from './library-places.ts';
import type { LibraryPlace } from './library-places.ts';
import {
  LOCAL_SOURCES_FILE,
  defaultLocalSourceSettings,
  readLocalSourceSettings,
} from './settings.ts';
import type { LocalSourceSettings } from './settings.ts';

export type LibraryInOsu = {
  folder: string;
  /** With `own` and `unknown`, every folder that is so. */
  places: readonly (keyof DataPaths)[];
} & (
  | {
      /**
       * `own`: the library would write among osu!'s files; `inside`: it is a folder of its own
       * within osu!'s.
       */
      kind: 'own' | 'inside';
    }
  | { kind: 'unknown'; why: OsuDoubt }
);

export interface KnownOsu {
  settings: LocalSourceSettings;
  /** `settings` are the defaults then and say nothing. */
  damaged: boolean;
  read?: readonly string[];
}

const LIMIT_MS = 1500;
/**
 * A sleeping disk may take seconds to wake, and a library with links stays closed without an
 * answer.
 */
const LINKED_LIMIT_MS = 8000;

interface RealFolder {
  real: string;
  caseInsensitive: boolean;
}

export class OsuFolders {
  readonly #host: DetectHost;
  readonly #known: () => Promise<KnownOsu>;

  constructor(host: DetectHost, known: () => Promise<KnownOsu>) {
    this.#host = host;
    this.#known = known;
  }

  async #found(): Promise<string[]> {
    const { settings, read = [] } = await this.#known();
    return [...read, ...(await allOsuFolders(settings, forgiving(this.#host)))];
  }

  async contain(target: string): Promise<boolean> {
    return (await insideAny(await this.#found(), target)) || (await this.#insideUnknown(target));
  }

  async overlap(folder: string): Promise<boolean> {
    return (await overlapsAny(await this.#found(), folder)) || (await this.#insideUnknown(folder));
  }

  async foundIn(folder: string): Promise<string | null> {
    for (const osu of await this.#found()) if (await insideAny([folder], osu)) return osu;
    return null;
  }

  async refuse(target: string): Promise<void> {
    if (!(await this.contain(target))) return;
    throw new OrdError(
      'WRITE_FAILED',
      'Nothing can be saved inside an osu! folder. Choose another folder.',
    );
  }

  /**
   * Null when clear of osu!. A library with a folder that leads out of it is clear only when every
   * question was answered; for one without, what is not known does not matter.
   */
  async libraryIn(root: string): Promise<LibraryInOsu | null> {
    const inquiry = new Inquiry((await hasLinks(root)) ? LINKED_LIMIT_MS : LIMIT_MS);
    const host = inquiry.through(this.#host);
    const places = await libraryPlaces(root, inquiry);
    const outward = places.filter((place) => place.linked);
    const compared = new Map<LibraryPlace, RealFolder>();
    const around = new Map<LibraryPlace, RealFolder[]>();
    // The library's own surroundings first: they answer when a far place does not.
    for (const place of places) {
      if (place.name !== 'root' && !place.linked) continue;
      compared.set(place, await located(inquiry, place.real));
      const unknown = await unknownAround(host, place.real);
      const parts = unknown === null ? [] : osuDataFolders(unknown);
      around.set(place, await locatedAll(inquiry, parts));
    }
    const found = await locatedAll(inquiry, await this.#search(host, inquiry));
    const [library] = places;
    const own: LibraryPlace[] = [];
    let inside: string | null = null;
    for (const place of places) {
      const folder = compared.get(place) ?? (await located(inquiry, place.real));
      for (const osu of [...found, ...(around.get(place) ?? around.get(library!)!)]) {
        if (!holds(osu, folder)) continue;
        if (holds(folder, osu)) own.push(place);
        else if (place === library) inside ??= root;
        // An installation's folder also holds what is not osu!'s: only the folders in it are.
        else if (place.linked && !(await looksLikeOsu(host, osu.real))) own.push(place);
        else if (place.linked) inside ??= place.folder;
      }
    }
    const { doubt } = inquiry;
    const names = (some: readonly LibraryPlace[]) => [...new Set(some.map(({ name }) => name))];
    if (own.length > 0) {
      const all = own[0] === library ? places : [...own, ...(doubt === null ? [] : outward)];
      return { kind: 'own', folder: own[0]!.folder, places: names(all) };
    }
    if (doubt !== null && outward.length > 0) {
      const all = outward[0] === library ? places : outward;
      return { kind: 'unknown', why: doubt, folder: outward[0]!.folder, places: names(all) };
    }
    return inside === null ? null : { kind: 'inside', folder: inside, places: [] };
  }

  async #search(host: DetectHost, inquiry: Inquiry): Promise<string[]> {
    let known: KnownOsu;
    try {
      known = await this.#known();
      if (known.damaged) inquiry.note('damaged');
    } catch {
      inquiry.note('unreadable');
      known = { settings: defaultLocalSourceSettings(), damaged: false };
    }
    try {
      const songsMissing = (): void => inquiry.note('songs');
      return [...(known.read ?? []), ...(await allOsuFolders(known.settings, host, songsMissing))];
    } catch {
      inquiry.note('noAnswer');
      return [...(known.read ?? [])];
    }
  }

  async #insideUnknown(target: string): Promise<boolean> {
    return (await unknownAround(forgiving(this.#host), await realPathOrGiven(target))) !== null;
  }
}

function located(inquiry: Inquiry, folder: string): Promise<RealFolder> {
  const given = path.resolve(folder);
  return inquiry.ask(
    async () => {
      const real = await realPathOf(folder);
      return { real, caseInsensitive: await caseInsensitiveAt(real) };
    },
    { real: given, caseInsensitive: defaultCaseInsensitive(process.platform, given) },
  );
}

function locatedAll(inquiry: Inquiry, folders: readonly string[]): Promise<RealFolder[]> {
  return Promise.all([...new Set(folders)].map((folder) => located(inquiry, folder)));
}

function holds(outer: RealFolder, inner: RealFolder): boolean {
  return folderContains(outer.real, inner.real, outer.caseInsensitive || inner.caseInsensitive);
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
  return new OsuFolders(host, () => readKnownOsu(file));
}

export async function readKnownOsu(file: string): Promise<KnownOsu> {
  let damaged = false;
  const settings = await readLocalSourceSettings(file, () => (damaged = true));
  return { settings, damaged };
}
