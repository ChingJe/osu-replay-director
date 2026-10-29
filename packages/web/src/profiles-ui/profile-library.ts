/**
 * The user's style profiles as the page knows them: the library's list (kept up to date by the
 * `profiles.changed` event), and the calls that change it. A project names the profile it was
 * made with as `profile:<id>`.
 *
 * The presets the studio once kept in the page's storage become profiles of the library the
 * first time the list is read (the projects made with them then name the new profiles); each
 * stays where it was until it is saved, so that a failure loses none and repeats none.
 */

import {
  BUILTIN_STYLES,
  DEFAULT_PROGRAM_SETTINGS,
  classicThemeWithAccent,
  resolveSceneLooks,
  timelineFromProgram,
} from '@ord/core';
import type { Profile, ProfileParts, StoredProfile } from '@ord/core';
import { bridge, call, onEvent } from '../ipc.ts';
import { projectScenes } from '../playback/video-look.ts';
import { loadUserPresets, movedPreset, presetLook } from '../studio/project.ts';
import type { ProjectStorage } from '../studio/project.ts';
import { newProfile } from './profile-look.ts';

/** The prefix of a project's `presetId` that names a profile of the library. */
const PROFILE_PREFIX = 'profile:';

/** The `presetId` a project made with the profile `id` keeps. */
export function profilePresetId(id: string): string {
  return `${PROFILE_PREFIX}${id}`;
}

/** The profile id a project's `presetId` names; null when it names none. */
export function profileIdOf(presetId: string | null): string | null {
  return presetId?.startsWith(PROFILE_PREFIX) === true
    ? presetId.slice(PROFILE_PREFIX.length)
    : null;
}

/** What the migration of the old presets needs. */
export interface PresetMigration {
  store: ProjectStorage | null;
  save(profile: Profile): Promise<StoredProfile>;
  appVersion: string;
  /** The settings' accent: the colour of a preset kept in the classic theme. */
  accent: string;
}

/**
 * Saves each preset kept in the page's storage as a profile (its layout, theme and, when it
 * kept them, scenes); each one saved is taken out of the storage at once, and the projects made
 * with it name the new profile from then on. Returns how many it saved. A failure leaves the
 * presets not saved yet where they were, for the next try.
 */
export async function migrateUserPresets(migration: PresetMigration): Promise<number> {
  const presets = loadUserPresets(migration.store);
  if (presets.length === 0) return 0;
  for (const preset of presets) {
    const look = presetLook(preset.id, presets)!;
    const parts: ProfileParts = {
      layout: look.layout,
      theme: look.theme ?? classicThemeWithAccent(migration.accent),
    };
    if (look.scenes !== undefined) {
      // A failure card that follows the effect is the default effect's card.
      const timeline = timelineFromProgram(DEFAULT_PROGRAM_SETTINGS);
      parts.scenes = resolveSceneLooks(
        projectScenes({ scenes: look.scenes, timeline }),
        BUILTIN_STYLES,
      ).scenes;
    }
    const saved = await migration.save(newProfile(preset.name, parts, migration.appVersion, null));
    movedPreset(preset.id, profilePresetId(saved.id), migration.store);
  }
  return presets.length;
}

type Listener = () => void;

export interface ProfileLibraryOptions {
  /** The settings' accent (the colour of an old preset kept in the classic theme). */
  accent(): string;
  /** Where the old presets and the projects are kept; the page's storage when absent. */
  store?: ProjectStorage | null;
}

/** The library's profiles, for the page. */
export class ProfileLibrary {
  /** By name, as the library lists them. */
  profiles: readonly StoredProfile[] = [];
  /** Why the list could not be read; null when it was (or is being) read. */
  problem: string | null = null;
  private readonly listeners = new Set<Listener>();
  private reading: Promise<void> | null = null;
  private migrated = false;
  private readonly options: ProfileLibraryOptions;

  constructor(options: ProfileLibraryOptions) {
    this.options = options;
    onEvent(window.ord, 'profiles.changed', () => void this.refresh());
  }

  /** Calls `listener` whenever the list changes; returns what stops it. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The profile a project's `presetId` names, if the library has it. */
  find(presetId: string | null): StoredProfile | null {
    const id = profileIdOf(presetId);
    return id === null ? null : (this.profiles.find((entry) => entry.id === id) ?? null);
  }

  /** Reads the list again (the first time, after the old presets became profiles). */
  refresh(): Promise<void> {
    this.reading ??= this.read().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  private async read(): Promise<void> {
    try {
      bridge();
      if (!this.migrated) {
        this.migrated = true;
        const { version } = await call('app.info', {});
        await migrateUserPresets({
          store: this.options.store === undefined ? pageStorage() : this.options.store,
          save: (profile) => call('profiles.save', { id: null, profile }),
          appVersion: version,
          accent: this.options.accent(),
        }).catch((error: unknown) => console.error('The presets could not be moved:', error));
      }
      this.profiles = await call('profiles.list', {});
      this.problem = null;
    } catch (error) {
      this.problem = error instanceof Error ? error.message : 'The profiles could not be read.';
    }
    for (const listener of this.listeners) listener();
  }
}

function pageStorage(): ProjectStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
