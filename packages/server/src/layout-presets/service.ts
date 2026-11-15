/**
 * The layout presets of the library (`layoutPresets.*`): listing and changing the user's layout presets,
 * writing `.ordlayout` files of them, and importing such files in two steps: a preview that
 * reads and checks the whole file and writes nothing, and the import itself, which reads and
 * checks it again before it writes the files the chosen parts use and the new layout preset.
 */

import { stat } from 'node:fs/promises';
import path from 'node:path';
import {
  BUILTIN_STYLES,
  LAYOUT_PRESET_FILE_EXTENSION,
  LAYOUT_PRESET_LIMITS,
  SCENE_KINDS,
  checkLayoutPreset,
  layoutPresetWithParts,
  shownName,
  skinByName,
} from '@ord/core';
import type {
  LayoutPreset,
  LayoutPresetAsset,
  LayoutPresetImportPreview,
  LayoutPresetImportResult,
  LayoutPresetPart,
  SkinInfo,
  StoredLayoutPreset,
} from '@ord/core';
import { dataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import type { TrashItem } from '../fs/trash.ts';
import { fileSha256, readLayoutPresetArchive, writeLayoutPresetArchive } from './archive.ts';
import { AssetLibrary } from '../assets/asset-library.ts';
import { usesOf } from '../projects/uses.ts';
import { LayoutPresetStore } from './store.ts';

export interface LayoutPresetServiceOptions {
  /** The library folder (it can move): layout presets go in `layoutPresets`, their files in `assets`. */
  libraryDir(): string;
  /** The library's skins (a layout preset names its skin). */
  skins(): Promise<SkinInfo[]>;
  /** Whether ffmpeg is set up. */
  ffmpegReady(): Promise<boolean>;
  /** A layout preset was saved, renamed, added or deleted. */
  onChange(): void;
  warn(message: string, error?: unknown): void;
  /**
   * The library's asset folder, where the files layout presets pack are kept; by default the folder
   * `assets` of the library, whose files only the layout presets use.
   */
  assets?: AssetLibrary;
}

/** The styles `layoutPreset` names that `BUILTIN_STYLES` does not have, each once. */
function unknownStyles(layoutPreset: Readonly<LayoutPreset>): string[] {
  const ids = new Set<string>();
  for (const element of layoutPreset.parts.layout?.elements ?? []) ids.add(element.styleId);
  for (const kind of SCENE_KINDS) {
    const scene = layoutPreset.parts.scenes?.[kind];
    if (scene !== undefined) ids.add(scene.styleId);
  }
  return [...ids].filter((id) => BUILTIN_STYLES.get(id) === undefined).sort();
}

/** `name` as a layout preset's name: trimmed, 1–80 characters. */
function layoutPresetName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '' || trimmed.length > LAYOUT_PRESET_LIMITS.name) {
    throw new OrdError(
      'BAD_REQUEST',
      `A layout preset's name has 1 to ${LAYOUT_PRESET_LIMITS.name} characters.`,
    );
  }
  return trimmed;
}

export class LayoutPresetService {
  readonly #options: LayoutPresetServiceOptions;
  readonly #store: LayoutPresetStore;
  readonly #assets: AssetLibrary;

  constructor(options: LayoutPresetServiceOptions) {
    this.#options = options;
    this.#store = new LayoutPresetStore(
      () => dataPaths(options.libraryDir()).layoutPresets,
      (message, error) => options.warn(message, error),
    );
    this.#assets =
      options.assets ??
      new AssetLibrary({
        folder: () => dataPaths(options.libraryDir()).assets,
        inUse: () => this.assetHashes(),
      });
  }

  list(): Promise<StoredLayoutPreset[]> {
    return this.#store.list();
  }

  get(id: string): Promise<StoredLayoutPreset> {
    return this.#store.get(id);
  }

  /**
   * The hashes of the files the library's layout presets may use (every hash their files hold, those
   * this version cannot read included).
   */
  assetHashes(): Promise<Set<string>> {
    return this.#store.hashes();
  }

  /** The hashes in the layout preset files that cannot be read as layout presets, one set for each. */
  unreadableUses(): Promise<Set<string>[]> {
    return this.#store.unreadableHashes();
  }

  /**
   * The readable layout presets with the files each names, by name (what `assets.usage` tells of
   * the layout presets). Throws when a layout preset's file cannot be read.
   */
  async fileUses(): Promise<{ id: string; name: string; hashes: Set<string> }[]> {
    const uses: { id: string; name: string; hashes: Set<string> }[] = [];
    for (const { id, layoutPreset } of await this.#store.list()) {
      uses.push({ id, name: layoutPreset.manifest.name, hashes: await this.#store.hashesOf(id) });
    }
    return uses;
  }

  /**
   * Where in the layout preset `id` each of the files `hashes` is used, in words (none when it is
   * gone); the layout preset is read once for all of them.
   */
  async placesOf(id: string, hashes: readonly string[]): Promise<Map<string, string[]>> {
    const found = await this.#store.get(id).catch(() => null);
    return new Map(
      hashes.map((hash) => [hash, found === null ? [] : usesOf(found.layoutPreset, hash)]),
    );
  }

  /** Saves `layoutPreset` under `id` (a new layout preset when null); every file it packs must be here. */
  async save(id: string | null, layoutPreset: LayoutPreset): Promise<StoredLayoutPreset> {
    const problem = checkLayoutPreset(layoutPreset);
    if (problem !== null)
      throw new OrdError('BAD_REQUEST', `The layout preset is not valid: ${problem}`);
    // The files are checked and the layout preset written in one turn of the asset folder, so that
    // no removal of unused files comes between.
    const saved = await this.#assets.exclusive(async () => {
      for (const asset of layoutPreset.assets) {
        // A file the layout preset only names (it was too large to pack) may be missing here.
        const present = await this.#assets.files.claim(asset, asset.bytes);
        if (!present && asset.packed) {
          throw new OrdError(
            'NOT_FOUND',
            `The file ${shownName(asset.name)} is not in the library.`,
          );
        }
      }
      return this.#store.save(id, layoutPreset);
    });
    this.#options.onChange();
    return saved;
  }

  async rename(id: string, name: string): Promise<StoredLayoutPreset> {
    const { layoutPreset } = await this.#store.get(id);
    const renamed = {
      ...layoutPreset,
      manifest: { ...layoutPreset.manifest, name: layoutPresetName(name) },
    };
    const saved = await this.#store.save(id, renamed);
    this.#options.onChange();
    return saved;
  }

  async duplicate(id: string): Promise<StoredLayoutPreset> {
    const { layoutPreset } = await this.#store.get(id);
    const name = `${layoutPreset.manifest.name.slice(0, LAYOUT_PRESET_LIMITS.name - 5).trimEnd()} copy`;
    const saved = await this.#store.save(null, {
      ...layoutPreset,
      manifest: { ...layoutPreset.manifest, name },
    });
    this.#options.onChange();
    return saved;
  }

  /** Moves the layout preset `id` to the system's trash (`trash`). */
  async delete(id: string, trash: TrashItem): Promise<void> {
    await this.#store.delete(id, trash);
    this.#options.onChange();
  }

  /**
   * Writes the layout preset `id` with only `parts` (and the files they use) as the `.ordlayout` file
   * `file`, by `author`.
   */
  async exportFile(
    id: string,
    parts: readonly LayoutPresetPart[],
    author: string,
    file: string,
  ): Promise<void> {
    const { layoutPreset } = await this.#store.get(id);
    const chosen = layoutPresetWithParts(layoutPreset, parts);
    chosen.manifest.author = author.trim().slice(0, LAYOUT_PRESET_LIMITS.author);
    // Only a file that can be imported again is written.
    const problem = checkLayoutPreset(chosen);
    if (problem !== null) {
      throw new OrdError('BAD_REQUEST', `That layout preset cannot be exported: ${problem}`);
    }
    await writeLayoutPresetArchive(file, chosen, (asset) => this.#assets.files.file(asset));
  }

  /** What the `.ordlayout` file `file` holds; writes nothing. */
  async previewImport(file: string): Promise<LayoutPresetImportPreview> {
    const layoutPreset = await readLayoutPresetArchive(file, undefined, this.#assets.media);
    const skin = layoutPreset.parts.skin;
    const missingSkin =
      skin === undefined || skinByName(await this.#options.skins(), skin.name) !== null
        ? null
        : skin.name;
    return {
      fileName: path.basename(file),
      bytes: (await stat(file)).size,
      layoutPreset,
      // Taken after the read, so that it is the hash of what was read.
      sha256: await fileSha256(file),
      missingSkin,
      ffmpegReady: await this.#options.ffmpegReady(),
      unknownStyles: unknownStyles(layoutPreset),
    };
  }

  /**
   * Reads and checks `file` again, then writes the files the chosen `parts` use and, unless
   * `name` is null, a new layout preset of those parts called `name`. BAD_REQUEST, writing nothing,
   * when the file's SHA-256 is no longer `sha256` (the one its preview gave).
   */
  async import(
    file: string,
    sha256: string,
    parts: readonly LayoutPresetPart[],
    name: string | null,
  ): Promise<LayoutPresetImportResult> {
    const newName = name === null ? null : layoutPresetName(name);
    // The files are added and the layout preset written in one turn of the asset folder, so that no
    // removal of unused files comes between. Files only applied (no layout preset written) are kept
    // for a while after they were added, for the page to refer to them.
    const result = await this.#assets.exclusive(async () => {
      // Only the files the parts chosen use are added.
      const read = await this.#readAdding(
        file,
        (asset, layoutPreset) =>
          layoutPresetWithParts(layoutPreset, parts).assets.some(
            (used) => used.sha256 === asset.sha256,
          ),
        sha256,
      );
      const chosen = layoutPresetWithParts(read, parts);
      if (newName === null) return { layoutPreset: chosen, stored: null };
      chosen.manifest.name = newName;
      return { layoutPreset: chosen, stored: await this.#store.save(null, chosen) };
    });
    if (result.stored !== null) this.#options.onChange();
    return result;
  }

  /**
   * Reads and checks `file`, streaming the packed files `wanted` takes into the asset folder,
   * where they take their place only once the whole file passed (and, when `sha256` is given,
   * the file still has that hash: it was read as it is now). Called within the asset folder's
   * `exclusive`.
   */
  async #readAdding(
    file: string,
    wanted: (asset: LayoutPresetAsset, layoutPreset: LayoutPreset) => boolean,
    sha256: string | null = null,
  ): Promise<LayoutPreset> {
    const adding = await this.#assets.begin();
    try {
      const read = await readLayoutPresetArchive(
        file,
        (asset, layoutPreset) => (wanted(asset, layoutPreset) ? adding.target(asset) : null),
        this.#assets.media,
      );
      if (sha256 !== null && (await fileSha256(file)) !== sha256) {
        throw new OrdError(
          'BAD_REQUEST',
          'That layout preset file changed after it was previewed; import it again.',
        );
      }
      await adding.keep();
      return read;
    } catch (error) {
      await adding.drop();
      throw error;
    }
  }

  /**
   * The layout preset the command line's `--layout-preset` names: an `.ordlayout` file (whose files are
   * then added to the library, for the export to draw), or else the name of one of the
   * library's (the same name in another case when no name matches exactly). NOT_FOUND when
   * there is no such file or no layout preset of that name, BAD_REQUEST when there are several.
   * `accept` sees the layout preset first and may throw to refuse it: then nothing is written.
   */
  async forCommandLine(
    nameOrFile: string,
    accept: (layoutPreset: LayoutPreset) => Promise<void> | void = () => {},
  ): Promise<LayoutPreset> {
    if (nameOrFile.toLowerCase().endsWith(LAYOUT_PRESET_FILE_EXTENSION)) {
      // Read once to see the layout preset, then again to add its files (if it is still that file).
      const layoutPreset = await readLayoutPresetArchive(nameOrFile, undefined, this.#assets.media);
      const sha256 = await fileSha256(nameOrFile);
      await accept(layoutPreset);
      // Its files are kept for a while after they were added, for the export to draw them.
      return this.#assets.exclusive(async () => this.#readAdding(nameOrFile, () => true, sha256));
    }
    const layoutPresets = await this.#store.list();
    const exact = layoutPresets.filter((entry) => entry.layoutPreset.manifest.name === nameOrFile);
    const folded = nameOrFile.toLowerCase();
    const matches =
      exact.length > 0
        ? exact
        : layoutPresets.filter(
            (entry) => entry.layoutPreset.manifest.name.toLowerCase() === folded,
          );
    if (matches.length === 0) {
      throw new OrdError('NOT_FOUND', `There is no layout preset called "${nameOrFile}".`);
    }
    if (matches.length > 1) {
      throw new OrdError(
        'BAD_REQUEST',
        `Several layout presets are called "${nameOrFile}"; rename one, or give its .ordlayout file.`,
      );
    }
    await accept(matches[0]!.layoutPreset);
    return matches[0]!.layoutPreset;
  }
}
