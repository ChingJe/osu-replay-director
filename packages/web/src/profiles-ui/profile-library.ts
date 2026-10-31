/**
 * The user's style profiles as the page knows them: the library's list (kept up to date by the
 * `profiles.changed` event), and the calls that change it. A project names the profile it was
 * made with as `profile:<id>`.
 */

import type { StoredProfile } from '@ord/core';
import { bridge, call, onEvent } from '../ipc.ts';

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

type Listener = () => void;

/** The library's profiles, for the page. */
export class ProfileLibrary {
  /** By name, as the library lists them. */
  profiles: readonly StoredProfile[] = [];
  /** Why the list could not be read; null when it was (or is being) read. */
  problem: string | null = null;
  private readonly listeners = new Set<Listener>();
  private reading: Promise<void> | null = null;

  constructor() {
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

  /** Reads the list again. */
  refresh(): Promise<void> {
    this.reading ??= this.read().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  private async read(): Promise<void> {
    try {
      bridge();
      this.profiles = await call('profiles.list', {});
      this.problem = null;
    } catch (error) {
      this.problem = error instanceof Error ? error.message : 'The profiles could not be read.';
    }
    for (const listener of this.listeners) listener();
  }
}
