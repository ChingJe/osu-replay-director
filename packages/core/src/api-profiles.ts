/**
 * Style profiles over IPC: the `profiles.*` channels and events of `IpcContract` (see `api.ts`).
 *
 * The main process keeps the user's profiles in the library folder, one `profiles/<id>.json` each
 * (the format of `profile.json` in an `.ordprofile` file; the files a profile packs are kept in
 * the library's asset folder, by their hash). It reads and writes `.ordprofile` files itself: the
 * page names a profile by id, or a file the user picked or dropped by its path, and never
 * receives a path back.
 *
 * Importing is two steps: `profiles.previewImport` reads and checks the whole file and writes
 * nothing; `profiles.import` reads and checks it again and only then writes the files and the
 * profile.
 */

import type { EmptyRequest } from './api.ts';
import type { Profile, ProfilePart } from './profile/profile.ts';

/** A profile's id in the library: lower-case letters, digits and dashes. */
export const PROFILE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Most profiles the library keeps. */
export const MAX_PROFILES = 200;

/** A profile of the library. */
export interface StoredProfile {
  id: string;
  /** When it was last saved, ms since 1970-01-01 UTC. */
  modifiedAt: number;
  profile: Profile;
}

/** What an `.ordprofile` file holds, read and checked, for the user to choose what to import. */
export interface ProfileImportPreview {
  /** The file's name (without its folder). */
  fileName: string;
  /** The file's size, bytes. */
  bytes: number;
  /** The profile, brought to the current format. */
  profile: Profile;
  /** The format version the file was written in; older versions were migrated. */
  fileVersion: number;
  /** The skin the profile names when the library has no skin of that name; else null. */
  missingSkin: string | null;
  /** Whether ffmpeg is set up (the profile's export settings may ask for it). */
  ffmpegReady: boolean;
  /**
   * The styles the profile names that this version does not have (by id, each once): their
   * elements and scenes show in their type's default style.
   */
  unknownStyles: string[];
}

/** What an import wrote. */
export interface ProfileImportResult {
  /** The profile with the parts chosen (and the files they use). */
  profile: Profile;
  /** The new profile of the library; null when it was only applied (`name` null). */
  stored: StoredProfile | null;
}

export interface ProfileChannels {
  /** The library's profiles, by name. Files that are not readable profiles are left out. */
  'profiles.list': { request: EmptyRequest; response: StoredProfile[] };
  /** One profile; NOT_FOUND when there is none of that id. */
  'profiles.get': { request: { id: string }; response: StoredProfile };
  /**
   * Saves `profile` (it must pass `checkProfile`, with every file it packs already in the
   * library) under `id`, in place of the one there, or as a new profile when `id` is null.
   * BAD_REQUEST when the library already has `MAX_PROFILES` and this one is new; NOT_FOUND when
   * a file it packs is not in the library.
   */
  'profiles.save': { request: { id: string | null; profile: Profile }; response: StoredProfile };
  /** Renames a profile (1–80 characters). */
  'profiles.rename': { request: { id: string; name: string }; response: StoredProfile };
  /** Saves a copy of a profile as a new one, named "<name> copy". */
  'profiles.duplicate': { request: { id: string }; response: StoredProfile };
  /** Moves a profile's file to the system's trash. */
  'profiles.delete': { request: { id: string }; response: null };
  /**
   * Shows the save dialog and writes the profile `id` with only `parts` (and the files they use)
   * as an `.ordprofile` file; `author` replaces the profile's author in the file. Resolves to the
   * file's name, or null when the dialog was cancelled.
   */
  'profiles.exportFile': {
    request: { id: string; parts: ProfilePart[]; author: string };
    response: string | null;
  };
  /** Shows the open dialog for one `.ordprofile` file; its path, or null when cancelled. */
  'profiles.pickFile': { request: EmptyRequest; response: string | null };
  /**
   * Reads and checks the `.ordprofile` file at `path` and writes nothing. INVALID_ARCHIVE (with
   * what is wrong) for anything that is not a valid profile file.
   */
  'profiles.previewImport': { request: { path: string }; response: ProfileImportPreview };
  /**
   * Reads and checks the file again, then writes the files the chosen `parts` use and, unless
   * `name` is null, a new profile of those parts named `name`.
   */
  'profiles.import': {
    request: { path: string; parts: ProfilePart[]; name: string | null };
    response: ProfileImportResult;
  };
}

/** The names of {@link ProfileChannels}; `IPC_CHANNELS` includes them. */
export const PROFILE_IPC_CHANNELS = [
  'profiles.list',
  'profiles.get',
  'profiles.save',
  'profiles.rename',
  'profiles.duplicate',
  'profiles.delete',
  'profiles.exportFile',
  'profiles.pickFile',
  'profiles.previewImport',
  'profiles.import',
] as const satisfies readonly (keyof ProfileChannels)[];

/** The `profiles.*` events; part of `IpcEvents`. */
export interface ProfileEvents {
  /** A profile was saved, renamed, added or deleted: lists of them are stale. */
  'profiles.changed': Record<string, never>;
}
