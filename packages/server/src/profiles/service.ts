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
  skinByName,
} from '@ord/core';
import type {
  Profile,
  ProfileImportPreview,
  ProfileImportResult,
  ProfilePart,
  SkinInfo,
  StoredProfile,
} from '@ord/core';
import { OrdError } from '../errors.ts';
import type { TrashItem } from '../library/delete-items.ts';
import { readProfileArchive, writeProfileArchive } from './archive.ts';
import { AssetFiles } from './asset-files.ts';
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
  readonly #assets: AssetFiles;

  constructor(options: ProfileServiceOptions) {
    this.#options = options;
    this.#store = new ProfileStore(
      () => path.join(options.libraryDir(), 'profiles'),
      (message, error) => options.warn(message, error),
    );
    this.#assets = new AssetFiles(() => path.join(options.libraryDir(), 'assets'));
  }

  list(): Promise<StoredProfile[]> {
    return this.#store.list();
  }

  get(id: string): Promise<StoredProfile> {
    return this.#store.get(id);
  }

  /** Saves `profile` under `id` (a new profile when null); every file it packs must be here. */
  async save(id: string | null, profile: Profile): Promise<StoredProfile> {
    const problem = checkProfile(profile);
    if (problem !== null) throw new OrdError('BAD_REQUEST', `The profile is not valid: ${problem}`);
    for (const asset of profile.assets) {
      if (!(await this.#assets.has(asset, asset.bytes))) {
        throw new OrdError('NOT_FOUND', `The file ${asset.name} is not in the library.`);
      }
    }
    const saved = await this.#store.save(id, profile);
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
    const files = new Map<string, Uint8Array>();
    for (const asset of chosen.assets) {
      const bytes = await this.#assets.read(asset);
      if (bytes === null) {
        throw new OrdError('NOT_FOUND', `The file ${asset.name} is not in the library.`);
      }
      files.set(asset.sha256, bytes);
    }
    await writeProfileArchive(file, chosen, files);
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
      missingSkin,
      ffmpegReady: await this.#options.ffmpegReady(),
      unknownStyles: unknownStyles(profile),
    };
  }

  /**
   * Reads and checks `file` again, then writes the files the chosen `parts` use and, unless
   * `name` is null, a new profile of those parts called `name`.
   */
  async import(
    file: string,
    parts: readonly ProfilePart[],
    name: string | null,
  ): Promise<ProfileImportResult> {
    const read = await readProfileArchive(file);
    const chosen = profileWithParts(read.profile, parts);
    if (name !== null) chosen.manifest.name = profileName(name);
    for (const asset of chosen.assets) {
      await this.#assets.write(asset, read.files.get(asset.sha256)!);
    }
    if (name === null) return { profile: chosen, stored: null };
    const stored = await this.#store.save(null, chosen);
    this.#options.onChange();
    return { profile: chosen, stored };
  }

  /**
   * The profile the command line's `--profile` names: an `.ordprofile` file (whose files are
   * then added to the library, for the export to draw), or else the name of one of the
   * library's (the same name in another case when no name matches exactly). BAD_REQUEST when
   * there is none of that name, or several.
   */
  async forCommandLine(nameOrFile: string): Promise<Profile> {
    if (nameOrFile.toLowerCase().endsWith(PROFILE_FILE_EXTENSION)) {
      const read = await readProfileArchive(nameOrFile);
      for (const asset of read.profile.assets) {
        await this.#assets.write(asset, read.files.get(asset.sha256)!);
      }
      return read.profile;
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
    return matches[0]!.profile;
  }
}
