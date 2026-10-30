/**
 * The style profiles of the library (`profiles.*`): listing and changing the user's profiles,
 * writing `.ordprofile` files of them, and importing such files in two steps: a preview that
 * reads and checks the whole file and writes nothing, and the import itself, which reads and
 * checks it again before it writes the files the chosen parts use and the new profile.
 */

import { stat } from 'node:fs/promises';
import path from 'node:path';
import {
  BUILTIN_STYLES,
  PROFILE_FILE_EXTENSION,
  PROFILE_LIMITS,
  SCENE_KINDS,
  checkProfile,
  profileWithParts,
  shownName,
  skinByName,
} from '@ord/core';
import type {
  Profile,
  ProfileAsset,
  ProfileImportPreview,
  ProfileImportResult,
  ProfilePart,
  SkinInfo,
  StoredProfile,
} from '@ord/core';
import { OrdError } from '../errors.ts';
import type { TrashItem } from '../library/delete-items.ts';
import { fileSha256, readProfileArchive, writeProfileArchive } from './archive.ts';
import type { ReadProfile } from './archive.ts';
import { AssetLibrary } from '../assets/asset-library.ts';
import { ProfileStore } from './store.ts';

export interface ProfileServiceOptions {
  /** The library folder (it can move): profiles go in `profiles`, their files in `assets`. */
  libraryDir(): string;
  /** The library's skins (a profile names its skin). */
  skins(): Promise<SkinInfo[]>;
  /** Whether ffmpeg is set up. */
  ffmpegReady(): Promise<boolean>;
  /** A profile was saved, renamed, added or deleted. */
  onChange(): void;
  warn(message: string, error?: unknown): void;
  /**
   * The library's asset folder, where the files profiles pack are kept; by default the folder
   * `assets` of the library, whose files only the profiles use.
   */
  assets?: AssetLibrary;
}

/** The styles `profile` names that `BUILTIN_STYLES` does not have, each once. */
function unknownStyles(profile: Readonly<Profile>): string[] {
  const ids = new Set<string>();
  for (const element of profile.parts.layout?.elements ?? []) ids.add(element.styleId);
  for (const kind of SCENE_KINDS) {
    const scene = profile.parts.scenes?.[kind];
    if (scene !== undefined) ids.add(scene.styleId);
  }
  return [...ids].filter((id) => BUILTIN_STYLES.get(id) === undefined).sort();
}

/** `name` as a profile's name: trimmed, 1–80 characters. */
function profileName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '' || trimmed.length > PROFILE_LIMITS.name) {
    throw new OrdError(
      'BAD_REQUEST',
      `A profile's name has 1 to ${PROFILE_LIMITS.name} characters.`,
    );
  }
  return trimmed;
}

export class ProfileService {
  readonly #options: ProfileServiceOptions;
  readonly #store: ProfileStore;
  readonly #assets: AssetLibrary;

  constructor(options: ProfileServiceOptions) {
    this.#options = options;
    this.#store = new ProfileStore(
      () => path.join(options.libraryDir(), 'profiles'),
      (message, error) => options.warn(message, error),
    );
    this.#assets =
      options.assets ??
      new AssetLibrary({
        folder: () => path.join(options.libraryDir(), 'assets'),
        inUse: () => this.assetHashes(),
      });
  }

  list(): Promise<StoredProfile[]> {
    return this.#store.list();
  }

  get(id: string): Promise<StoredProfile> {
    return this.#store.get(id);
  }

  /**
   * The hashes of the files the library's profiles may use (every hash their files hold, those
   * this version cannot read included).
   */
  assetHashes(): Promise<Set<string>> {
    return this.#store.hashes();
  }

  /** Saves `profile` under `id` (a new profile when null); every file it packs must be here. */
  async save(id: string | null, profile: Profile): Promise<StoredProfile> {
    const problem = checkProfile(profile);
    if (problem !== null) throw new OrdError('BAD_REQUEST', `The profile is not valid: ${problem}`);
    // The files are checked and the profile written in one turn of the asset folder, so that
    // no removal of unused files comes between.
    const saved = await this.#assets.exclusive(async () => {
      for (const asset of profile.assets) {
        if (!(await this.#assets.files.claim(asset, asset.bytes))) {
          throw new OrdError(
            'NOT_FOUND',
            `The file ${shownName(asset.name)} is not in the library.`,
          );
        }
      }
      return this.#store.save(id, profile);
    });
    this.#options.onChange();
    return saved;
  }

  async rename(id: string, name: string): Promise<StoredProfile> {
    const { profile } = await this.#store.get(id);
    const renamed = { ...profile, manifest: { ...profile.manifest, name: profileName(name) } };
    const saved = await this.#store.save(id, renamed);
    this.#options.onChange();
    return saved;
  }

  async duplicate(id: string): Promise<StoredProfile> {
    const { profile } = await this.#store.get(id);
    const name = `${profile.manifest.name.slice(0, PROFILE_LIMITS.name - 5).trimEnd()} copy`;
    const saved = await this.#store.save(null, {
      ...profile,
      manifest: { ...profile.manifest, name },
    });
    this.#options.onChange();
    return saved;
  }

  /** Moves the profile `id` to the system's trash (`trash`). */
  async delete(id: string, trash: TrashItem): Promise<void> {
    await this.#store.delete(id, trash);
    this.#options.onChange();
  }

  /**
   * Writes the profile `id` with only `parts` (and the files they use) as the `.ordprofile` file
   * `file`, by `author`.
   */
  async exportFile(
    id: string,
    parts: readonly ProfilePart[],
    author: string,
    file: string,
  ): Promise<void> {
    const { profile } = await this.#store.get(id);
    const chosen = profileWithParts(profile, parts);
    chosen.manifest.author = author.trim().slice(0, PROFILE_LIMITS.author);
    // Only a file that can be imported again is written.
    const problem = checkProfile(chosen);
    if (problem !== null) {
      throw new OrdError('BAD_REQUEST', `That style profile cannot be exported: ${problem}`);
    }
    await writeProfileArchive(file, chosen, (asset) => this.#assets.files.file(asset));
  }

  /** What the `.ordprofile` file `file` holds; writes nothing. */
  async previewImport(file: string): Promise<ProfileImportPreview> {
    const read = await readProfileArchive(file);
    const { profile } = read;
    const skin = profile.parts.skin;
    const missingSkin =
      skin === undefined || skinByName(await this.#options.skins(), skin.name) !== null
        ? null
        : skin.name;
    return {
      fileName: path.basename(file),
      bytes: (await stat(file)).size,
      profile,
      fileVersion: read.fileVersion,
      // Taken after the read, so that it is the hash of what was read.
      sha256: await fileSha256(file),
      missingSkin,
      ffmpegReady: await this.#options.ffmpegReady(),
      unknownStyles: unknownStyles(profile),
    };
  }

  /**
   * Reads and checks `file` again, then writes the files the chosen `parts` use and, unless
   * `name` is null, a new profile of those parts called `name`. BAD_REQUEST, writing nothing,
   * when the file's SHA-256 is no longer `sha256` (the one its preview gave).
   */
  async import(
    file: string,
    sha256: string,
    parts: readonly ProfilePart[],
    name: string | null,
  ): Promise<ProfileImportResult> {
    const newName = name === null ? null : profileName(name);
    // The files are added and the profile written in one turn of the asset folder, so that no
    // removal of unused files comes between. Files only applied (no profile written) are kept
    // for a while after they were added, for the page to refer to them.
    const result = await this.#assets.exclusive(async () => {
      // Only the files the parts chosen use are added.
      const read = await this.#readAdding(
        file,
        (asset, profile) =>
          profileWithParts(profile, parts).assets.some((used) => used.sha256 === asset.sha256),
        sha256,
      );
      const chosen = profileWithParts(read.profile, parts);
      if (newName === null) return { profile: chosen, stored: null };
      chosen.manifest.name = newName;
      return { profile: chosen, stored: await this.#store.save(null, chosen) };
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
    wanted: (asset: ProfileAsset, profile: Profile) => boolean,
    sha256: string | null = null,
  ): Promise<ReadProfile> {
    const adding = await this.#assets.begin();
    try {
      const read = await readProfileArchive(file, (asset, profile) =>
        wanted(asset, profile) ? adding.target(asset) : null,
      );
      if (sha256 !== null && (await fileSha256(file)) !== sha256) {
        throw new OrdError(
          'BAD_REQUEST',
          'That style profile file changed after it was previewed; import it again.',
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
   * The profile the command line's `--profile` names: an `.ordprofile` file (whose files are
   * then added to the library, for the export to draw), or else the name of one of the
   * library's (the same name in another case when no name matches exactly). NOT_FOUND when
   * there is no such file or no profile of that name, BAD_REQUEST when there are several.
   * `accept` sees the profile first and may throw to refuse it: then nothing is written.
   */
  async forCommandLine(
    nameOrFile: string,
    accept: (profile: Profile) => Promise<void> | void = () => {},
  ): Promise<Profile> {
    if (nameOrFile.toLowerCase().endsWith(PROFILE_FILE_EXTENSION)) {
      // Read once to see the profile, then again to add its files (if it is still that file).
      const { profile } = await readProfileArchive(nameOrFile);
      const sha256 = await fileSha256(nameOrFile);
      await accept(profile);
      // Its files are kept for a while after they were added, for the export to draw them.
      return this.#assets.exclusive(
        async () => (await this.#readAdding(nameOrFile, () => true, sha256)).profile,
      );
    }
    const profiles = await this.#store.list();
    const exact = profiles.filter((entry) => entry.profile.manifest.name === nameOrFile);
    const folded = nameOrFile.toLowerCase();
    const matches =
      exact.length > 0
        ? exact
        : profiles.filter((entry) => entry.profile.manifest.name.toLowerCase() === folded);
    if (matches.length === 0) {
      throw new OrdError('NOT_FOUND', `There is no style profile called "${nameOrFile}".`);
    }
    if (matches.length > 1) {
      throw new OrdError(
        'BAD_REQUEST',
        `Several style profiles are called "${nameOrFile}"; rename one, or give its .ordprofile file.`,
      );
    }
    await accept(matches[0]!.profile);
    return matches[0]!.profile;
  }
}
