/**
 * The user's layout presets, one `<id>.json` each, in the format of `layout-preset.json` in an `.ordlayout`
 * file. A file that cannot be read as one stays as it is: it is not listed (see `listNewer`) or written over.
 */

import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  MAX_LAYOUT_PRESETS,
  LAYOUT_PRESET_ID,
  LAYOUT_PRESET_LIMITS,
  isNewerFile,
  madeByNewer,
  readLayoutPresetJson,
} from '@ord/core';
import type {
  LayoutPreset,
  NewerLayoutPreset,
  PendingLayoutPresetUpgrade,
  StoredLayoutPreset,
} from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { OrdError } from '../errors.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { layoutPresetText, tooLargeTo } from './preset-json.ts';
import { isRecord } from '../fs/json-guards.ts';
import { requireFileReachable, requireReachable } from '../fs/reachable.ts';
import type { TrashItem } from '../fs/trash.ts';
import { V1_BACKUP_SUFFIX, copiedFrom, keysByName, scanUses } from '../fs/used-keys.ts';
import type { NamedKeys } from '../fs/used-keys.ts';

const LIBRARY_FOLDER = 'The library folder';
const NOT_READ = 'the layout presets were not read';

const FILE = /^([a-z0-9][a-z0-9-]{0,63})\.json$/;

/** `name` ordered as people read lists: case and accents aside, then as written. */
function byName(a: StoredLayoutPreset, b: StoredLayoutPreset): number {
  const nameA = a.layoutPreset.manifest.name;
  const nameB = b.layoutPreset.manifest.name;
  return (
    nameA.localeCompare(nameB, 'en', { sensitivity: 'base' }) ||
    (nameA < nameB ? -1 : nameA > nameB ? 1 : 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

const isNewer = (value: unknown): boolean =>
  isNewerFile(value, LAYOUT_PRESET_FORMAT, LAYOUT_PRESET_FORMAT_VERSION);

export class LayoutPresetStore {
  readonly #folder: () => string;
  readonly #warn: (message: string, error?: unknown) => void;
  readonly #refuseWrites: () => Promise<void>;
  /** The last change of the files asked for; each change waits for it (see {@link #serial}). */
  #lastChange: Promise<unknown> = Promise.resolve();

  /** `folder` gives the folder (in the library's, which can move). */
  constructor(
    folder: () => string,
    warn: (message: string, error?: unknown) => void,
    refuseWrites: () => Promise<void> = async () => {},
  ) {
    this.#folder = folder;
    this.#warn = warn;
    this.#refuseWrites = refuseWrites;
  }

  /**
   * Runs `task` (a change of the files, or a read that goes with one) after those asked for
   * before it, so that a save, a deletion and the write of an upgraded preset never interleave:
   * the one asked for last is the one that stays.
   */
  #serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#lastChange.then(task, task);
    this.#lastChange = run.catch(() => undefined);
    return run;
  }

  #file(id: string): string {
    if (!LAYOUT_PRESET_ID.test(id))
      throw new OrdError('BAD_REQUEST', 'That is not a layout preset id.');
    return path.join(this.#folder(), `${id}.json`);
  }

  /** Without the library folder every layout preset would look deleted. */
  #requireLibrary(done = NOT_READ): Promise<void> {
    return requireReachable(this.#folder(), LIBRARY_FOLDER, done);
  }

  async #names(done?: string): Promise<string[]> {
    try {
      return await readdir(this.#folder());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      await this.#requireLibrary(done);
      return [];
    }
  }

  async #ids(done?: string): Promise<string[]> {
    return (await this.#names(done)).flatMap((name) => FILE.exec(name)?.[1] ?? []);
  }

  /** The layout preset `id`, or null when there is no readable one. */
  async #read(id: string, inChain = false): Promise<StoredLayoutPreset | null> {
    const file = this.#file(id);
    let modifiedAt: number;
    let json: string;
    try {
      const info = await stat(file);
      if (!info.isFile()) return null;
      if (info.size > LAYOUT_PRESET_LIMITS.jsonBytes) {
        this.#warn(
          `The layout preset ${id} is larger than a layout preset may be; it is not listed.`,
        );
        return null;
      }
      modifiedAt = info.mtimeMs;
      json = await readFile(file, 'utf-8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        const words = { file: `The layout preset file ${id}.json` };
        throw filesystemFailure(error, NOT_READ, 'read', words) ?? error;
      }
      await this.#requireLibrary();
      return null;
    }
    const read = readLayoutPresetJson(json);
    if ('error' in read) {
      this.#warn(`The layout preset ${id} cannot be read (${read.error}); it is not listed.`);
      return null;
    }
    // A preset that uses styles of installed packs is not written again here: the upgrade knows
    // only the application's own styles, so those clips would not get their board data. The page
    // upgrades it with the installed packs and has it written (`writeUpgraded`); until then it is
    // upgraded as it is read.
    if (read.upgraded && read.layoutPreset.stylePacks.length === 0) {
      // The first time a file of the format before is read it is written again in the current one
      // (the same preset), and the file it replaces stays beside it.
      try {
        const rewrite = async (): Promise<number> => {
          // Written meanwhile (a save, a deletion): that is what stays.
          if ((await this.#readRaw(id))?.version !== 1) return modifiedAt;
          await this.#rewriteUpgraded(file, read.layoutPreset);
          return (await stat(file)).mtimeMs;
        };
        modifiedAt = await (inChain ? rewrite() : this.#serial(rewrite));
      } catch (error) {
        // Read as it is this time and tried again the next: nothing is lost.
        this.#warn(`The layout preset ${id} could not be written in the new format.`, error);
      }
    }
    return { id, modifiedAt: Math.floor(modifiedAt), layoutPreset: read.layoutPreset };
  }

  /**
   * Replaces the file `file` (a preset of the format before) with `preset`,
   * after keeping the old one as `<name>.v1-backup`. A backup that is there already is the first
   * one's and stays.
   */
  async #rewriteUpgraded(
    file: string,
    preset: Readonly<LayoutPreset>,
    modifiedAt?: Date,
  ): Promise<void> {
    await this.#refuseWrites();
    try {
      await copyFile(file, `${file}${V1_BACKUP_SUFFIX}`, constants.COPYFILE_EXCL);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    await writeFileAtomic(file, `${JSON.stringify(preset, null, 2)}\n`, {
      ...(modifiedAt === undefined ? {} : { modifiedAt }),
    });
  }

  /**
   * The presets of the format before that use styles of style packs, as the files hold them
   * (not upgraded): what the page upgrades by the packs installed, to have it written back with
   * {@link writeUpgraded}.
   */
  async pendingUpgrades(): Promise<PendingLayoutPresetUpgrade[]> {
    const pending: PendingLayoutPresetUpgrade[] = [];
    for (const id of await this.#ids()) {
      const raw = await this.#readRaw(id);
      if (raw === null) continue;
      const read = readLayoutPresetJson(raw.text);
      if ('error' in read || !read.upgraded || read.layoutPreset.stylePacks.length === 0) continue;
      pending.push({ id, layoutPreset: raw.value });
    }
    return pending;
  }

  /**
   * The file of the preset `id` as text, parsed, with its format version and modification time;
   * null when it is not there (or no longer, as a deletion meanwhile) or not JSON.
   */
  async #readRaw(
    id: string,
  ): Promise<{ text: string; value: unknown; version: unknown; modified: Date } | null> {
    try {
      const file = this.#file(id);
      const info = await stat(file);
      if (!info.isFile() || info.size > LAYOUT_PRESET_LIMITS.jsonBytes) return null;
      const text = await readFile(file, 'utf-8');
      const value = JSON.parse(text) as unknown;
      const version = (value as { version?: unknown } | null)?.version;
      return { text, value, version, modified: info.mtime };
    } catch {
      return null;
    }
  }

  /**
   * Writes `upgraded` (the preset `id` upgraded by the page, with the installed packs) in place
   * of the file of the format before, which stays beside it as `<name>.v1-backup` (the first
   * one's, as for any upgrade). It is no edit: the file keeps the time it was saved last, which is
   * what the list shows and orders by (set on the new file before it replaces the old one).
   * It runs in turn with every other change, and looks at the file again then: resolves false,
   * writing nothing, when the file is not of the format before any more or is gone (it was
   * written or deleted meanwhile, which stays); BAD_REQUEST when `upgraded` is not the file's
   * preset (the page only changes what the upgrade changes).
   */
  writeUpgraded(id: string, upgraded: Readonly<LayoutPreset>): Promise<boolean> {
    return this.#serial(async () => {
      const raw = await this.#readRaw(id);
      if (raw === null || raw.version !== 1) return false;
      const old = raw.value as Record<string, unknown>;
      for (const key of ['manifest', 'assets', 'stylePacks'] as const) {
        if (JSON.stringify(old[key]) !== JSON.stringify(upgraded[key])) {
          throw new OrdError('BAD_REQUEST', 'That is not the upgraded layout preset of the file.');
        }
      }
      await this.#rewriteUpgraded(this.#file(id), upgraded, raw.modified);
      return true;
    });
  }

  /** Every readable layout preset, by name. */
  async list(): Promise<StoredLayoutPreset[]> {
    const read = await Promise.all((await this.#ids()).map((id) => this.#read(id)));
    return read.filter((entry) => entry !== null).sort(byName);
  }

  /** The files a newer version wrote, and those too large to read, by id. */
  async listNewer(): Promise<NewerLayoutPreset[]> {
    const newer: NewerLayoutPreset[] = [];
    for (const id of (await this.#ids()).sort()) {
      const problem = await this.#tooLarge(id);
      if (problem !== null) {
        newer.push({ id, name: null, problem });
        continue;
      }
      const value = (await this.#readRaw(id))?.value;
      if (!isNewer(value) || !isRecord(value)) continue;
      const name = isRecord(value.manifest) ? value.manifest.name : null;
      const shown = typeof name === 'string' ? name.trim().slice(0, LAYOUT_PRESET_LIMITS.name) : '';
      newer.push({ id, name: shown === '' ? null : shown });
    }
    return newer;
  }

  /** Adds the hashes `file` holds; none for a layout preset deleted meanwhile. */
  #scan(file: string, hashes: Set<string>): Promise<void> {
    return scanUses(file, hashes, 'the layout-presets folder of the library', () =>
      requireFileReachable(file, LIBRARY_FOLDER, NOT_READ),
    );
  }

  /** The SHA-256 hashes the file of the layout preset `id` holds; none when the file is gone. */
  async hashesOf(id: string): Promise<Set<string>> {
    const hashes = new Set<string>();
    await this.#scan(this.#file(id), hashes);
    return hashes;
  }

  /**
   * Every SHA-256 the layout presets' files hold, read as text: the files the layout presets pack, those of
   * layout presets this version cannot read (made by a newer one, or larger than this one takes)
   * included, and those of the copies kept. Throws when one of the files cannot be read, so that nothing is taken as unused
   * because of it.
   */
  async hashes(): Promise<Set<string>> {
    const hashes = new Set<string>();
    for (const name of await this.#names()) {
      if (!FILE.test(copiedFrom(name) ?? name)) continue;
      await this.#scan(path.join(this.#folder(), name), hashes);
    }
    return hashes;
  }

  /** What each copy kept of a layout preset's file names, by name. */
  async copies(): Promise<NamedKeys[]> {
    const names = (await this.#names()).filter((name) => FILE.test(copiedFrom(name) ?? ''));
    return keysByName(this.#folder(), names, (file, keys) => this.#scan(file, keys));
  }

  /** The hashes in the layout preset files that cannot be read as layout presets, one set for each. */
  async unreadableHashes(): Promise<Set<string>[]> {
    const readable = new Set((await this.list()).map((entry) => entry.id));
    const sets: Set<string>[] = [];
    for (const id of await this.#ids()) {
      if (!readable.has(id)) sets.push(await this.hashesOf(id));
    }
    return sets;
  }

  /** Why the file of `id` is too large to read; null when it is not. */
  async #tooLarge(id: string): Promise<string | null> {
    const info = await stat(this.#file(id)).catch(() => null);
    return info?.isFile() === true && info.size > LAYOUT_PRESET_LIMITS.jsonBytes
      ? tooLargeTo('read', info.size)
      : null;
  }

  /** Refuses to replace a file that this version cannot read: what it holds is kept nowhere else. */
  async #refuseUnreadable(id: string): Promise<void> {
    await this.#refuseNewer(id);
    const raw = await this.#readRaw(id);
    if (raw !== null && !('error' in readLayoutPresetJson(raw.text))) return;
    const tooLarge = await this.#tooLarge(id);
    const unread = 'The file of this layout preset cannot be read; it is not written over.';
    throw new OrdError('BAD_REQUEST', tooLarge ?? unread);
  }

  async #refuseNewer(id: string): Promise<void> {
    const raw = await this.#readRaw(id);
    if (isNewer(raw?.value)) {
      throw new OrdError('NEWER_VERSION', madeByNewer('This layout preset'));
    }
  }

  async #missing(id: string): Promise<never> {
    await this.#refuseNewer(id);
    throw new OrdError('NOT_FOUND', 'That layout preset is not there.');
  }

  /** The layout preset `id`; NOT_FOUND when there is no readable one. */
  async get(id: string): Promise<StoredLayoutPreset> {
    return (await this.#read(id)) ?? this.#missing(id);
  }

  /**
   * Writes `layoutPreset` (already checked) under `id`, or under a new id when `id` is null (BAD_REQUEST
   * when the library already has `MAX_LAYOUT_PRESETS`).
   */
  save(id: string | null, layoutPreset: Readonly<LayoutPreset>): Promise<StoredLayoutPreset> {
    return this.#serial(() => this.#saveNow(id, layoutPreset));
  }

  /**
   * Changes the layout preset `id` with `change` in one turn of the changes (nothing written
   * between the read and the write): saved in place, or as a new layout preset with `asNew`.
   * NOT_FOUND when there is no readable one.
   */
  modify(
    id: string,
    change: (layoutPreset: LayoutPreset) => LayoutPreset,
    asNew = false,
  ): Promise<StoredLayoutPreset> {
    return this.#serial(async () => {
      const found = (await this.#read(id, true)) ?? (await this.#missing(id));
      return this.#saveNow(asNew ? null : id, change(found.layoutPreset));
    });
  }

  async #saveNow(
    id: string | null,
    layoutPreset: Readonly<LayoutPreset>,
  ): Promise<StoredLayoutPreset> {
    const ids = await this.#ids('the layout preset was not saved');
    if ((id === null || !ids.includes(id)) && ids.length >= MAX_LAYOUT_PRESETS) {
      throw new OrdError(
        'BAD_REQUEST',
        `The library already has ${MAX_LAYOUT_PRESETS} layout presets; delete one first.`,
      );
    }
    if (id !== null && ids.includes(id)) await this.#refuseUnreadable(id);
    let target = id;
    while (target === null || (id === null && ids.includes(target))) {
      target = randomBytes(6).toString('hex');
    }
    // Refused before anything is written: a file over the limit would not be listed again.
    const text = layoutPresetText(layoutPreset, 'save');
    const file = this.#file(target);
    await mkdir(this.#folder(), { recursive: true });
    await writeFileAtomic(file, text);
    return { id: target, modifiedAt: Math.floor((await stat(file)).mtimeMs), layoutPreset };
  }

  /**
   * Moves the layout preset `id`'s file to the trash, and removes the copy kept of a version 1
   * file (none is not an error); NOT_FOUND when there is none. In order with the writes.
   */
  delete(id: string, trash: TrashItem): Promise<void> {
    const file = this.#file(id);
    return this.#serial(async () => {
      if (!(await this.#ids('the layout preset was not deleted')).includes(id)) {
        throw new OrdError('NOT_FOUND', 'That layout preset is not there.');
      }
      await trash(file);
      await rm(`${file}${V1_BACKUP_SUFFIX}`, { force: true });
    });
  }
}
