/**
 * The layout presets of the library (`layoutPresets.*`): listing and changing the user's layout presets,
 * writing `.ordlayout` files of them, and importing such files in two steps: a preview that
 * reads and checks the whole file and writes nothing, and the import itself, which reads and
 * checks it again before it writes the files the chosen parts use and the new layout preset.
 */

import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  builtinAsLayoutPreset,
  LAYOUT_PRESET_FILE_EXTENSION,
  LAYOUT_PRESET_LIMITS,
  SCENE_KINDS,
  checkLayoutPreset,
  layoutPresetWithParts,
  savedElementClips,
  shapeOfLayoutPreset,
  shownName,
  skinByName,
} from '@ord/core';
import type {
  LayoutPreset,
  LayoutPresetAsset,
  LayoutPresetImportPreview,
  LayoutPresetImportStylePack,
  LayoutPresetStylePack,
  NewerLayoutPreset,
  PendingLayoutPresetUpgrade,
  StylePackChoice,
  LayoutPresetImportResult,
  LayoutPresetPart,
  SkinInfo,
  StoredLayoutPreset,
} from '@ord/core';
import { dataPaths } from '../data-dir.ts';
import type { DataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import { filesystemFailure } from '../fs/failures.ts';
import type { TrashItem } from '../fs/trash.ts';
import type { NamedKeys } from '../fs/used-keys.ts';
import { fileSha256, readLayoutPresetArchive, writeLayoutPresetArchive } from './archive.ts';
import type { StylePackTarget } from './archive.ts';
import { AssetLibrary } from '../assets/asset-library.ts';
import { usesOf } from '../projects/uses.ts';
import { LayoutPresetStore } from './store.ts';
import type { DraftStore } from '../style-packs/drafts.ts';
import type { StylePackService } from '../style-packs/service.ts';

export interface LayoutPresetServiceOptions {
  /** The installed style packs: layout presets carry the packs their elements use. */
  stylePacks: StylePackService;
  /**
   * The drafts of folders of styles being edited: a project may name one, so a layout preset
   * saved from it carries its pack too, from here, exactly like an installed one.
   */
  drafts?: Pick<DraftStore, 'archiveFile'>;
  /** The library folder (it can move): layout presets go in `layoutPresets`, their files in `assets`. */
  libraryDir(): string;
  refuseWrites?(places: readonly (keyof DataPaths)[]): Promise<void>;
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

/**
 * The styles `layoutPreset` names that `BUILTIN_STYLES` does not have and no pack it carries
 * provides, each once.
 */
function unknownStyles(layoutPreset: Readonly<LayoutPreset>): string[] {
  const ids = new Set<string>();
  const { tracks } = layoutPreset.parts;
  for (const clip of tracks === undefined ? [] : savedElementClips(tracks)) ids.add(clip.styleId);
  for (const kind of SCENE_KINDS) {
    for (const look of layoutPreset.parts.scenes?.[kind] ?? []) ids.add(look.styleId);
  }
  return [...ids]
    .filter((id) => id.startsWith('builtin:') && BUILTIN_STYLES.get(id) === undefined)
    .sort();
}

/**
 * Refuses a choice of parts that leaves a layout preset with nothing in it. The theme a file of
 * version 1 leaves behind stays only when it will be used (see `layoutPresetWithParts`), so a file
 * of nothing else can still be used with no part chosen.
 */
function refuseNothing(layoutPreset: Readonly<LayoutPreset>): void {
  if (Object.keys(layoutPreset.parts).length === 0) {
    throw new OrdError('BAD_REQUEST', 'Choose at least one part.');
  }
}

/** Where the file of a style pack read from an archive is kept while the archive is handled. */
function packFile(scratch: string, pack: Pick<LayoutPresetStylePack, 'sha256'>): string {
  return path.join(scratch, `${pack.sha256}.ordstyle`);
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
      () => options.refuseWrites?.(['layoutPresets']) ?? Promise.resolve(),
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

  listNewer(): Promise<NewerLayoutPreset[]> {
    return this.#store.listNewer();
  }

  get(id: string): Promise<StoredLayoutPreset> {
    return this.#store.get(id);
  }

  /** The presets of the format before that use style packs, for the page to upgrade (see the store). */
  pendingUpgrades(): Promise<PendingLayoutPresetUpgrade[]> {
    return this.#store.pendingUpgrades();
  }

  /** Writes the preset `id` upgraded by the page (see the store); the lists are told when it was. */
  async writeUpgraded(id: string, upgraded: LayoutPreset): Promise<boolean> {
    const problem = checkLayoutPreset(upgraded);
    if (problem !== null)
      throw new OrdError('BAD_REQUEST', `The layout preset is not valid: ${problem}`);
    const written = await this.#store.writeUpgraded(id, upgraded);
    if (written) this.#options.onChange();
    return written;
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

  /** The files that each copy kept of a layout preset's file names. */
  copyUses(): Promise<NamedKeys[]> {
    return this.#store.copies();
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
      return this.#store.save(id, await this.#withInstalledPacks(layoutPreset));
    });
    this.#options.onChange();
    return saved;
  }

  /**
   * `layoutPreset` without the style packs that are no longer installed (exporting it needs each
   * pack's file): their elements already fall back to their type's default style.
   */
  async #withInstalledPacks(layoutPreset: LayoutPreset): Promise<LayoutPreset> {
    const stylePacks: LayoutPresetStylePack[] = [];
    for (const pack of layoutPreset.stylePacks) {
      if ((await this.#archiveOf(pack.sha256)) !== null) stylePacks.push(pack);
      else
        this.#options.warn(
          `The style pack ${shownName(pack.id)} is no longer installed; it is left out.`,
        );
    }
    return stylePacks.length === layoutPreset.stylePacks.length
      ? layoutPreset
      : { ...layoutPreset, stylePacks };
  }

  /**
   * The `.ordstyle` file the pack `sha256` was kept as: among the installed packs' first, else
   * among the drafts'; null when neither has it.
   */
  async #archiveOf(sha256: string): Promise<string | null> {
    const { stylePacks, drafts } = this.#options;
    for (const file of [stylePacks.archiveFile(sha256), drafts?.archiveFile(sha256)]) {
      if (
        file !== undefined &&
        (await stat(file).then(
          () => true,
          () => false,
        ))
      )
        return file;
    }
    return null;
  }

  async rename(id: string, name: string): Promise<StoredLayoutPreset> {
    const wanted = layoutPresetName(name);
    const saved = await this.#store.modify(id, (layoutPreset) => ({
      ...layoutPreset,
      manifest: { ...layoutPreset.manifest, name: wanted },
    }));
    this.#options.onChange();
    return saved;
  }

  async duplicate(id: string): Promise<StoredLayoutPreset> {
    const saved = await this.#store.modify(
      id,
      (layoutPreset) => {
        const name = `${layoutPreset.manifest.name.slice(0, LAYOUT_PRESET_LIMITS.name - 5).trimEnd()} copy`;
        return { ...layoutPreset, manifest: { ...layoutPreset.manifest, name } };
      },
      true,
    );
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
    const chosen = await this.#withInstalledPacks(layoutPresetWithParts(layoutPreset, parts));
    refuseNothing(chosen);
    chosen.manifest.author = author.trim().slice(0, LAYOUT_PRESET_LIMITS.author);
    // Only a file that can be imported again is written.
    const problem = checkLayoutPreset(chosen);
    if (problem !== null) {
      throw new OrdError('BAD_REQUEST', `That layout preset cannot be exported: ${problem}`);
    }
    const archives = new Map<string, string>();
    for (const pack of chosen.stylePacks) {
      const archive = await this.#archiveOf(pack.sha256);
      if (archive !== null) archives.set(pack.sha256, archive);
    }
    await writeLayoutPresetArchive(
      file,
      chosen,
      (asset) => this.#assets.files.file(asset),
      (pack) => archives.get(pack.sha256) ?? this.#options.stylePacks.archiveFile(pack.sha256),
      (message, error) => this.#options.warn(message, error),
    );
  }

  /** What the `.ordlayout` file `file` holds; writes nothing. */
  async previewImport(file: string): Promise<LayoutPresetImportPreview> {
    const scratch = await mkdtemp(path.join(tmpdir(), 'ord-layout-styles-'));
    try {
      return await this.#preview(file, scratch);
    } catch (error) {
      throw filesystemFailure(error, 'nothing was imported', 'both') ?? error;
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  async #preview(file: string, scratch: string): Promise<LayoutPresetImportPreview> {
    const layoutPreset = await readLayoutPresetArchive(
      file,
      undefined,
      this.#assets.media,
      (pack) => packFile(scratch, pack),
    );
    const stylePacks = await this.#packStatuses(layoutPreset.stylePacks, scratch);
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
      stylePacks: stylePacks.map((entry) => entry.status),
    };
  }

  /**
   * The style packs of a layout preset read from a file (their files in `scratch`), each checked
   * as an install checks it and compared with what is installed.
   */
  async #packStatuses(
    packs: readonly LayoutPresetStylePack[],
    scratch: string,
  ): Promise<
    {
      pack: LayoutPresetStylePack;
      status: LayoutPresetImportStylePack;
      installed: { version: string; sha256: string } | null;
    }[]
  > {
    const statuses = [];
    for (const pack of packs) {
      const preview = await this.#options.stylePacks.preview(packFile(scratch, pack));
      const shown = shownName(pack.id);
      if (!preview.ok) {
        throw new OrdError(
          'INVALID_ARCHIVE',
          `This is not a usable layout preset: the style pack ${shown} in it is not usable (${preview.errors[0]}).`,
        );
      }
      if (preview.manifest.id !== pack.id || preview.manifest.version !== pack.version) {
        throw new OrdError(
          'INVALID_ARCHIVE',
          `This is not a usable layout preset: the style pack ${shown} is not the one its list says.`,
        );
      }
      statuses.push({
        pack,
        installed: preview.installed,
        status: {
          id: pack.id,
          name: preview.manifest.name,
          version: pack.version,
          sha256: pack.sha256,
          state:
            preview.relation === 'new'
              ? ('new' as const)
              : preview.relation === 'same'
                ? ('same' as const)
                : ('conflict' as const),
          installedVersion: preview.installed?.version ?? null,
        },
      });
    }
    return statuses;
  }

  /**
   * Installs the style packs of `chosen` (read from a file whose packs are in `scratch`) that
   * the user does not have, and resolves the ones installed in another version by `choices`;
   * the layout preset's list then names what is installed. BAD_REQUEST when a pack in conflict
   * has no choice, nothing installed for it.
   */
  async #installPacks(
    chosen: LayoutPreset,
    scratch: string,
    choices: Readonly<Record<string, StylePackChoice>>,
  ): Promise<() => Promise<void>> {
    const statuses = await this.#packStatuses(chosen.stylePacks, scratch);
    for (const { status } of statuses) {
      if (status.state === 'conflict' && choices[status.id] === undefined) {
        throw new OrdError(
          'BAD_REQUEST',
          `Choose which version of the style pack ${shownName(status.name)} to use.`,
        );
      }
    }
    const used: LayoutPresetStylePack[] = [];
    // What each pack installed here replaced, to put it back if the import cannot finish.
    const before: [string, string | null][] = [];
    const undo = async (): Promise<void> => {
      for (const [id, previous] of before.reverse()) {
        await this.#options.stylePacks.revert(id, previous).catch((error: unknown) => {
          this.#options.warn(`The style pack ${shownName(id)} could not be put back.`, error);
        });
      }
    };
    try {
      for (const { pack, status, installed } of statuses) {
        const choice = choices[status.id];
        if (status.state === 'new' || (status.state === 'conflict' && choice === 'preset')) {
          const previous = await this.#options.stylePacks.installedHash(status.id);
          await this.#options.stylePacks.install(
            packFile(scratch, pack),
            pack.sha256,
            status.state === 'conflict',
          );
          before.push([status.id, previous]);
          used.push(pack);
        } else if (status.state === 'conflict' && installed !== null) {
          used.push({ id: pack.id, version: installed.version, sha256: installed.sha256 });
        } else {
          used.push(pack);
        }
      }
    } catch (error) {
      await undo();
      throw error;
    }
    chosen.stylePacks = used;
    return undo;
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
    stylePacks: Readonly<Record<string, StylePackChoice>> = {},
  ): Promise<LayoutPresetImportResult> {
    const newName = name === null ? null : layoutPresetName(name);
    const scratch = await mkdtemp(path.join(tmpdir(), 'ord-layout-styles-'));
    try {
      return await this.#import(file, sha256, parts, newName, stylePacks, scratch);
    } catch (error) {
      throw filesystemFailure(error, 'nothing was imported', 'both') ?? error;
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  async #import(
    file: string,
    sha256: string,
    parts: readonly LayoutPresetPart[],
    newName: string | null,
    stylePacks: Readonly<Record<string, StylePackChoice>>,
    scratch: string,
  ): Promise<LayoutPresetImportResult> {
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
        (pack) => packFile(scratch, pack),
      );
      const chosen = layoutPresetWithParts(read, parts);
      refuseNothing(chosen);
      const undo = await this.#installPacks(chosen, scratch, stylePacks);
      if (newName === null) return { layoutPreset: chosen, stored: null };
      chosen.manifest.name = newName;
      try {
        return { layoutPreset: chosen, stored: await this.#store.save(null, chosen) };
      } catch (error) {
        // All or nothing: the packs this import installed go back to what they were.
        await undo();
        throw error;
      }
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
    styleTarget?: StylePackTarget,
  ): Promise<LayoutPreset> {
    const adding = await this.#assets.begin();
    try {
      const read = await readLayoutPresetArchive(
        file,
        (asset, layoutPreset) => (wanted(asset, layoutPreset) ? adding.target(asset) : null),
        this.#assets.media,
        styleTarget,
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
   * library's or of a built-in one (the user's own first; the same name in another case when no
   * name matches exactly). NOT_FOUND when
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
      // Its files are kept for a while after they were added, for the export to draw them. Its
      // style packs the user does not have are installed; one installed in another version
      // stays as it is.
      const scratch = await mkdtemp(path.join(tmpdir(), 'ord-layout-styles-'));
      try {
        const read = await this.#assets.exclusive(async () =>
          this.#readAdding(
            nameOrFile,
            () => true,
            sha256,
            (pack) => packFile(scratch, pack),
          ),
        );
        await this.#installPacks(
          read,
          scratch,
          Object.fromEntries(read.stylePacks.map((pack) => [pack.id, 'mine' as const])),
        );
        return read;
      } finally {
        await rm(scratch, { recursive: true, force: true });
      }
    }
    // The user's own come before the built-in ones of the same name; an exact name before one
    // that differs in case.
    const own = (await this.#store.list()).map((entry) => entry.layoutPreset);
    const builtins = BUILTIN_LAYOUT_PRESETS.map(builtinAsLayoutPreset);
    const folded = nameOrFile.toLowerCase();
    const named = (from: LayoutPreset[], same: (name: string) => boolean) =>
      from.filter((entry) => same(entry.manifest.name));
    const exactly = (name: string) => name === nameOrFile;
    const loosely = (name: string) => name.toLowerCase() === folded;
    const matches =
      [
        named(own, exactly),
        named(builtins, exactly),
        named(own, loosely),
        named(builtins, loosely),
      ].find((found) => found.length > 0) ?? [];
    if (matches.length === 0) {
      throw new OrdError('NOT_FOUND', `There is no layout preset called "${nameOrFile}".`);
    }
    if (matches.length > 1) {
      const vertical = matches.filter((entry) => shapeOfLayoutPreset(entry) === 'vertical').length;
      const horizontal = matches.length - vertical;
      const shapes =
        vertical > 0 && horizontal > 0 ? ` (${horizontal} horizontal, ${vertical} vertical)` : '';
      throw new OrdError(
        'BAD_REQUEST',
        `Several layout presets are called "${nameOrFile}"${shapes}; rename one, or give its .ordlayout file.`,
      );
    }
    await accept(matches[0]!);
    return matches[0]!;
  }
}
