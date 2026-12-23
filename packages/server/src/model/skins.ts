import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { builtinSkinId, defaultSkinIni, foldName, isSafeSegment, parseSkinIni } from '@ord/core';
import type { SkinInfo, SkinManifest, SkinPresence, UnlistedSkin } from '@ord/core';
import { folderLacks } from '../fs/folder-lacks.ts';
import { isFolder } from '../fs/is-folder.ts';
import { compareCodeUnits } from '../ordering.ts';
import { buildFileIndex } from './file-index.ts';
import { DUPLICATE_ID_MESSAGE, IdMap } from './id-map.ts';
import { readSkinIni } from './skin-ini-file.ts';
import { isGone, provenHeld } from './skin-record.ts';
import type { SkinRecord } from './skin-record.ts';

const SKIN_INI_KEY = 'skin.ini';

/**
 * Builds the manifest of a skin folder: the lower-cased file index and the
 * parsed `skin.ini` (osu! stable's defaults when the skin has none or has one that is too large). Only a
 * `skin.ini` at the top of the folder counts, matched case-insensitively.
 */
export async function scanSkin(
  dir: string,
  skinId: string,
  warn: (message: string) => void = () => {},
): Promise<SkinManifest> {
  const files = await buildFileIndex(dir);
  const iniPath = files[SKIN_INI_KEY];
  const text = iniPath === undefined ? null : await readSkinIni(path.join(dir, iniPath), warn);
  const ini = text === null ? defaultSkinIni() : parseSkinIni(text);
  return { id: skinId, files, ini };
}

/** Something that went wrong with one skin folder while loading; that skin is left out. */
export interface SkinLoadProblem {
  skinId: string;
  error: unknown;
}

/** The list entry of a skin; a skin without a name in `skin.ini` is named after `fallbackName`. */
function skinInfo(manifest: SkinManifest, fallbackName: string, builtin: boolean): SkinInfo {
  return {
    id: manifest.id,
    name: manifest.ini.general.name || fallbackName,
    author: manifest.ini.general.author,
    builtin,
  };
}

function byNameThenId(a: SkinInfo, b: SkinInfo): number {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

/**
 * In-memory index of the imported skins, rebuilt from `skins/<skinId>/` on
 * startup. Skin ids are case-insensitive (see {@link IdMap}).
 */
export class SkinLibrary {
  private skins = new IdMap<SkinManifest>();
  private readonly skinsDir: string;
  /** The library folder, as the record names it. */
  private readonly root: string;
  private readonly record: SkinRecord;
  /** The names in the folder when it was last loaded, folded; null when they prove nothing. */
  private held: ReadonlySet<string> | null = null;

  constructor(root: string, skinsDir: string, record: SkinRecord) {
    this.root = root;
    this.skinsDir = skinsDir;
    this.record = record;
  }

  /**
   * Loads every skin folder. A folder that cannot be read is left out and
   * reported, as is a folder whose name differs from an earlier one (in sort
   * order) only in case.
   */
  async load(): Promise<SkinLoadProblem[]> {
    await this.record.load();
    // Read into a new map, which then replaces the old one: until then, the old one is listed.
    const skins = new IdMap<SkinManifest>();
    const problems: SkinLoadProblem[] = [];
    const entries = await readdir(this.skinsDir, { withFileTypes: true });
    entries.sort((a, b) => compareCodeUnits(a.name, b.name));
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (skins.has(entry.name)) {
        problems.push({ skinId: entry.name, error: new Error(DUPLICATE_ID_MESSAGE) });
        continue;
      }
      try {
        skins.set(entry.name, await scanSkin(path.join(this.skinsDir, entry.name), entry.name));
      } catch (error) {
        problems.push({ skinId: entry.name, error });
      }
    }
    this.skins = skins;
    const listed = this.list();
    const names = new Set(entries.map((entry) => foldName(entry.name)));
    this.held = provenHeld(listed.length, names);
    this.record.read(this.root, listed, this.held);
    return problems;
  }

  list(): SkinInfo[] {
    return [...this.skins]
      .map(([, manifest]) => skinInfo(manifest, manifest.id, false))
      .sort(byNameThenId);
  }

  manifest(skinId: string): SkinManifest | undefined {
    return this.skins.get(skinId);
  }

  /** Where the skin `skinId` stands (see `SkinPresence`), by the rule of the record. */
  async presence(skinId: string): Promise<SkinPresence> {
    const entry = this.skins.entry(skinId);
    if (entry && (await isFolder(path.join(this.skinsDir, entry.id)))) {
      return { state: 'here', name: skinInfo(entry.value, entry.id, false).name };
    }
    const known = this.record.get(skinId);
    const name = known?.name ?? null;
    if (isGone(known)) return { state: 'gone', name };
    const other =
      known === null
        ? this.held !== null && !this.held.has(foldName(skinId))
        : !known.folders.includes(this.root);
    const elsewhere = other && (await isFolder(this.skinsDir));
    return elsewhere
      ? { state: 'away', name, reason: 'elsewhere', folder: known?.folders.at(-1) ?? null }
      : { state: 'away', name, reason: 'unreadable' };
  }

  unlisted(): UnlistedSkin[] {
    return this.record.unlisted([...this.skins].map(([id]) => id));
  }

  set(skinId: string, manifest: SkinManifest): void {
    this.skins.set(skinId, manifest);
    this.record.read(this.root, [skinInfo(manifest, skinId, false)], null);
  }

  /** The folder of the skin `skinId` (in any case); null when there is none. */
  folder(skinId: string): string | null {
    const entry = this.skins.entry(skinId);
    return entry ? path.join(this.skinsDir, entry.id) : null;
  }

  /** Forgets the skin `skinId` (its folder is gone). */
  remove(skinId: string): void {
    this.skins.delete(skinId);
    this.record.deleted(this.root, skinId);
  }
}

/**
 * The skins that ship with the application: every sub-folder of `root` that
 * has a `skin.ini` at its top. They are read once and never written. A
 * missing `root` simply means there are none. Like imported skins, their ids
 * are case-insensitive (see {@link IdMap}).
 */
export class BuiltinSkinLibrary {
  private readonly skins = new IdMap<{ manifest: SkinManifest; name: string }>();
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  async load(): Promise<SkinLoadProblem[]> {
    this.skins.clear();
    const problems: SkinLoadProblem[] = [];
    let entries: Dirent[];
    try {
      entries = await readdir(this.root, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return problems;
      throw error;
    }
    entries.sort((a, b) => compareCodeUnits(a.name, b.name));
    for (const entry of entries) {
      // The folder name becomes part of ord://builtin/skins/<name>/ URLs.
      if (!entry.isDirectory() || !isSafeSegment(entry.name)) continue;
      const id = builtinSkinId(entry.name);
      let manifest: SkinManifest;
      try {
        manifest = await scanSkin(path.join(this.root, entry.name), id);
      } catch (error) {
        problems.push({ skinId: id, error });
        continue;
      }
      // A folder without a skin.ini is not a skin, so it cannot clash with one.
      if (manifest.files[SKIN_INI_KEY] === undefined) continue;
      if (this.skins.has(id)) {
        problems.push({ skinId: id, error: new Error(DUPLICATE_ID_MESSAGE) });
        continue;
      }
      this.skins.set(id, { manifest, name: entry.name });
    }
    return problems;
  }

  list(): SkinInfo[] {
    return [...this.skins]
      .map(([, { manifest, name }]) => skinInfo(manifest, name, true))
      .sort(byNameThenId);
  }

  /** `folder` is the skin's id without its source. */
  async presence(folder: string): Promise<SkinPresence> {
    const skin = this.skins.get(builtinSkinId(folder));
    if (skin === undefined) {
      if (await folderLacks(this.root, folder)) return { state: 'gone', name: null };
      return { state: 'away', name: null, reason: 'unreadable' };
    }
    const { name } = skinInfo(skin.manifest, skin.name, true);
    if (await isFolder(path.join(this.root, skin.name))) return { state: 'here', name };
    return { state: 'away', name, reason: 'unreadable' };
  }

  /** The manifest of `skinId` in any case; its `id` is spelled like the folder. */
  manifest(skinId: string): SkinManifest | undefined {
    return this.skins.get(skinId)?.manifest;
  }
}
