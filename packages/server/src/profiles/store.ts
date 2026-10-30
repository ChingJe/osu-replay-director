/**
 * The user's style profiles, one `<id>.json` each in the library's `profiles` folder, in the
 * format of `profile.json` in an `.ordprofile` file (so that reading has one path: migrated, then
 * checked strictly). A file that is not a readable profile is left where it is and not listed.
 * Writes replace a file at once (never half written).
 */

import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { MAX_PROFILES, PROFILE_ID, PROFILE_LIMITS, readProfileJson } from '@ord/core';
import type { Profile, StoredProfile } from '@ord/core';
import { writeFileAtomic } from '../atomic-write.ts';
import { OrdError } from '../errors.ts';
import type { TrashItem } from '../library/delete-items.ts';

const FILE = /^([a-z0-9][a-z0-9-]{0,63})\.json$/;

/** `name` ordered as people read lists: case and accents aside, then as written. */
function byName(a: StoredProfile, b: StoredProfile): number {
  const nameA = a.profile.manifest.name;
  const nameB = b.profile.manifest.name;
  return (
    nameA.localeCompare(nameB, 'en', { sensitivity: 'base' }) ||
    (nameA < nameB ? -1 : nameA > nameB ? 1 : 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

export class ProfileStore {
  readonly #folder: () => string;
  readonly #warn: (message: string, error?: unknown) => void;

  /** `folder` gives the folder (in the library's, which can move). */
  constructor(folder: () => string, warn: (message: string, error?: unknown) => void) {
    this.#folder = folder;
    this.#warn = warn;
  }

  #file(id: string): string {
    if (!PROFILE_ID.test(id)) throw new OrdError('BAD_REQUEST', 'That is not a profile id.');
    return path.join(this.#folder(), `${id}.json`);
  }

  async #ids(): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(this.#folder());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    return names.flatMap((name) => FILE.exec(name)?.[1] ?? []);
  }

  /** The profile `id`, or null when there is no readable one. */
  async #read(id: string): Promise<StoredProfile | null> {
    const file = this.#file(id);
    let modifiedAt: number;
    let json: string;
    try {
      const info = await stat(file);
      if (!info.isFile()) return null;
      if (info.size > PROFILE_LIMITS.jsonBytes) {
        this.#warn(`The profile ${id} is larger than a profile may be; it is not listed.`);
        return null;
      }
      modifiedAt = info.mtimeMs;
      json = await readFile(file, 'utf-8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    const read = readProfileJson(json);
    if ('error' in read) {
      this.#warn(`The profile ${id} cannot be read (${read.error}); it is not listed.`);
      return null;
    }
    return { id, modifiedAt: Math.floor(modifiedAt), profile: read.profile };
  }

  /** Every readable profile, by name. */
  async list(): Promise<StoredProfile[]> {
    const read = await Promise.all((await this.#ids()).map((id) => this.#read(id)));
    return read.filter((entry) => entry !== null).sort(byName);
  }

  /**
   * Every SHA-256 the profiles' files hold, read as text: the files the profiles pack, those of
   * profiles this version cannot read (made by a newer one, or larger than this one takes)
   * included. Throws when a profile's file cannot be read, so that nothing is taken as unused
   * because of it.
   */
  async hashes(): Promise<Set<string>> {
    const hashes = new Set<string>();
    for (const id of await this.#ids()) {
      try {
        await scanHashes(this.#file(id), hashes);
      } catch (error) {
        // A profile deleted meanwhile uses nothing.
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
    }
    return hashes;
  }

  /** The profile `id`; NOT_FOUND when there is no readable one. */
  async get(id: string): Promise<StoredProfile> {
    const found = await this.#read(id);
    if (found === null) throw new OrdError('NOT_FOUND', 'That style profile is not there.');
    return found;
  }

  /**
   * Writes `profile` (already checked) under `id`, or under a new id when `id` is null (BAD_REQUEST
   * when the library already has `MAX_PROFILES`).
   */
  async save(id: string | null, profile: Readonly<Profile>): Promise<StoredProfile> {
    const ids = await this.#ids();
    if ((id === null || !ids.includes(id)) && ids.length >= MAX_PROFILES) {
      throw new OrdError(
        'BAD_REQUEST',
        `The library already has ${MAX_PROFILES} style profiles; delete one first.`,
      );
    }
    let target = id;
    while (target === null || (id === null && ids.includes(target))) {
      target = randomBytes(6).toString('hex');
    }
    const file = this.#file(target);
    await mkdir(this.#folder(), { recursive: true });
    await writeFileAtomic(file, `${JSON.stringify(profile, null, 2)}\n`);
    return { id: target, modifiedAt: Math.floor((await stat(file)).mtimeMs), profile };
  }

  /** Moves the profile `id`'s file to the trash; NOT_FOUND when there is none. */
  async delete(id: string, trash: TrashItem): Promise<void> {
    const file = this.#file(id);
    if (!(await this.#ids()).includes(id)) {
      throw new OrdError('NOT_FOUND', 'That style profile is not there.');
    }
    await trash(file);
  }
}

const HASH = /[0-9a-f]{64}/g;

/**
 * Adds every SHA-256 the text of `file` holds to `hashes`, reading it in pieces (a file of any
 * size): a hash cut between two pieces is found in the end of one joined to the next.
 */
async function scanHashes(file: string, hashes: Set<string>): Promise<void> {
  let carried = '';
  for await (const piece of createReadStream(file, { encoding: 'utf-8' })) {
    const text = carried + (piece as string);
    for (const [hash] of text.matchAll(HASH)) hashes.add(hash);
    carried = text.slice(-63);
  }
}
