import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { builtinSkinId, defaultSkinIni, isSafeSegment, parseSkinIni } from '@ord/core';
import type { SkinInfo, SkinManifest, SkinPresence } from '@ord/core';
import { folderLacks } from '../fs/folder-lacks.ts';
import { isFolder } from '../fs/is-folder.ts';
import { compareCodeUnits } from '../ordering.ts';
import { buildFileIndex } from './file-index.ts';
import { DUPLICATE_ID_MESSAGE, IdMap } from './id-map.ts';
import { readSkinIni } from './skin-ini-file.ts';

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

/**
 * Where the skin folder `folder` of `dir` stands, which the application itself keeps; `name`
 * is that of the skin when it is listed.
 */
async function ownSkinPresence(
  dir: string,
  folder: string,
  name: string | null,
): Promise<SkinPresence> {
  if (name !== null) {
    // One listed whose folder is not there is on its way back when an import is replacing it.
    if (await isFolder(path.join(dir, folder))) return { state: 'here', name };
  } else if (await folderLacks(dir, folder)) return { state: 'gone', name };
  return { state: 'away', name, reason: 'unreadable' };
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

  constructor(skinsDir: string) {
    this.skinsDir = skinsDir;
  }

  /**
   * Loads every skin folder. A folder that cannot be read is left out and
   * reported, as is a folder whose name differs from an earlier one (in sort
   * order) only in case.
   */
  async load(): Promise<SkinLoadProblem[]> {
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

  presence(skinId: string): Promise<SkinPresence> {
    const entry = this.skins.entry(skinId);
    const name = entry ? skinInfo(entry.value, entry.id, false).name : null;
    return ownSkinPresence(this.skinsDir, entry?.id ?? skinId, name);
  }

  set(skinId: string, manifest: SkinManifest): void {
    this.skins.set(skinId, manifest);
  }

  /** The folder of the skin `skinId` (in any case); null when there is none. */
  folder(skinId: string): string | null {
    const entry = this.skins.entry(skinId);
    return entry ? path.join(this.skinsDir, entry.id) : null;
  }

  /** Forgets the skin `skinId` (its folder is gone). */
  remove(skinId: string): void {
    this.skins.delete(skinId);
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
  presence(folder: string): Promise<SkinPresence> {
    const skin = this.skins.get(builtinSkinId(folder));
    const name = skin ? skinInfo(skin.manifest, skin.name, true).name : null;
    return ownSkinPresence(this.root, skin?.name ?? folder, name);
  }

  /** The manifest of `skinId` in any case; its `id` is spelled like the folder. */
  manifest(skinId: string): SkinManifest | undefined {
    return this.skins.get(skinId)?.manifest;
  }
}
