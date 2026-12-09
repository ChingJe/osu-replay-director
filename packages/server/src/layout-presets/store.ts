/**
 * The user's layout presets, one `<id>.json` each in the library's `layoutPresets` folder, in the
 * format of `layout-preset.json` in an `.ordlayout` file (so that reading has one path: migrated, then
 * checked strictly). A file that is not a readable layout preset is left where it is and not listed.
 * Writes replace a file at once (never half written).
 */

import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_LAYOUT_PRESETS,
  LAYOUT_PRESET_ID,
  LAYOUT_PRESET_LIMITS,
  readLayoutPresetJson,
} from '@ord/core';
import type { LayoutPreset, PendingLayoutPresetUpgrade, StoredLayoutPreset } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { OrdError } from '../errors.ts';
import { layoutPresetText } from './preset-json.ts';
import { scanHashesIfThere } from '../fs/hash-scan.ts';
import type { TrashItem } from '../fs/trash.ts';

const FILE = /^([a-z0-9][a-z0-9-]{0,63})\.json$/;

/** The end of the name a version 1 file is kept under when it is written in the current format. */
const V1_BACKUP_SUFFIX = '.v1-backup';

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

export class LayoutPresetStore {
  readonly #folder: () => string;
  readonly #warn: (message: string, error?: unknown) => void;

  /** `folder` gives the folder (in the library's, which can move). */
  constructor(folder: () => string, warn: (message: string, error?: unknown) => void) {
    this.#folder = folder;
    this.#warn = warn;
  }

  #file(id: string): string {
    if (!LAYOUT_PRESET_ID.test(id))
      throw new OrdError('BAD_REQUEST', 'That is not a layout preset id.');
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

  /** The layout preset `id`, or null when there is no readable one. */
  async #read(id: string): Promise<StoredLayoutPreset | null> {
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
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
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
        await this.#rewriteUpgraded(file, read.layoutPreset);
        modifiedAt = (await stat(file)).mtimeMs;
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
  async #rewriteUpgraded(file: string, preset: Readonly<LayoutPreset>): Promise<void> {
    try {
      await copyFile(file, `${file}${V1_BACKUP_SUFFIX}`, constants.COPYFILE_EXCL);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    await writeFileAtomic(file, `${JSON.stringify(preset, null, 2)}\n`);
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

  /** The file of the preset `id` as text and parsed; null when it is not there or not JSON. */
  async #readRaw(id: string): Promise<{ text: string; value: unknown } | null> {
    try {
      const file = this.#file(id);
      const info = await stat(file);
      if (!info.isFile() || info.size > LAYOUT_PRESET_LIMITS.jsonBytes) return null;
      const text = await readFile(file, 'utf-8');
      return { text, value: JSON.parse(text) as unknown };
    } catch {
      return null;
    }
  }

  /**
   * Writes `upgraded` (the preset `id` upgraded by the page, with the installed packs) in place
   * of the file of the format before, which stays beside it as `<name>.v1-backup` (the first
   * one's, as for any upgrade). It is no edit: the file keeps the time it was saved last, which is
   * what the list shows and orders by. Resolves false, writing nothing, when the file is not of
   * the format before any more (it was written meanwhile); BAD_REQUEST when `upgraded` is
   * not the file's preset (the page only changes what the upgrade changes).
   */
  async writeUpgraded(id: string, upgraded: Readonly<LayoutPreset>): Promise<boolean> {
    const raw = await this.#readRaw(id);
    const old = raw?.value as Partial<Record<string, unknown>> | undefined;
    if (raw === null || old?.version !== 1) return false;
    for (const key of ['manifest', 'assets', 'stylePacks'] as const) {
      if (JSON.stringify(old[key]) !== JSON.stringify(upgraded[key])) {
        throw new OrdError('BAD_REQUEST', 'That is not the upgraded layout preset of the file.');
      }
    }
    const file = this.#file(id);
    const { atime, mtime } = await stat(file);
    await this.#rewriteUpgraded(file, upgraded);
    await utimes(file, atime, mtime);
    return true;
  }

  /** Every readable layout preset, by name. */
  async list(): Promise<StoredLayoutPreset[]> {
    const read = await Promise.all((await this.#ids()).map((id) => this.#read(id)));
    return read.filter((entry) => entry !== null).sort(byName);
  }

  /** The SHA-256 hashes the file of the layout preset `id` holds; none when the file is gone. */
  async hashesOf(id: string): Promise<Set<string>> {
    const hashes = new Set<string>();
    await scanHashesIfThere(this.#file(id), hashes);
    return hashes;
  }

  /**
   * Every SHA-256 the layout presets' files hold, read as text: the files the layout presets pack, those of
   * layout presets this version cannot read (made by a newer one, or larger than this one takes)
   * included. Throws when a layout preset's file cannot be read, so that nothing is taken as unused
   * because of it.
   */
  async hashes(): Promise<Set<string>> {
    const hashes = new Set<string>();
    for (const id of await this.#ids()) {
      // A layout preset deleted meanwhile uses nothing.
      await scanHashesIfThere(this.#file(id), hashes);
    }
    return hashes;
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

  /** The layout preset `id`; NOT_FOUND when there is no readable one. */
  async get(id: string): Promise<StoredLayoutPreset> {
    const found = await this.#read(id);
    if (found === null) throw new OrdError('NOT_FOUND', 'That layout preset is not there.');
    return found;
  }

  /**
   * Writes `layoutPreset` (already checked) under `id`, or under a new id when `id` is null (BAD_REQUEST
   * when the library already has `MAX_LAYOUT_PRESETS`).
   */
  async save(id: string | null, layoutPreset: Readonly<LayoutPreset>): Promise<StoredLayoutPreset> {
    const ids = await this.#ids();
    if ((id === null || !ids.includes(id)) && ids.length >= MAX_LAYOUT_PRESETS) {
      throw new OrdError(
        'BAD_REQUEST',
        `The library already has ${MAX_LAYOUT_PRESETS} layout presets; delete one first.`,
      );
    }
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

  /** Moves the layout preset `id`'s file to the trash; NOT_FOUND when there is none. */
  async delete(id: string, trash: TrashItem): Promise<void> {
    const file = this.#file(id);
    if (!(await this.#ids()).includes(id)) {
      throw new OrdError('NOT_FOUND', 'That layout preset is not there.');
    }
    await trash(file);
  }
}
