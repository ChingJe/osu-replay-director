/**
 * The user's style profiles as the page knows them: the library's list (kept up to date by the
 * `profiles.changed` event), and the calls that change it. A project names the profile it was
 * made with as `profile:<id>`.
 */

import type { Profile, StoredProfile } from '@ord/core';
import { IpcCallError, bridge, call, onEvent } from '../ipc.ts';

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

/** Reads the library's profile `id`; null when the library has none of that id. */
export async function readProfile(id: string): Promise<Profile | null> {
  try {
    return (await call('profiles.get', { id })).profile;
  } catch (error) {
    if (error instanceof IpcCallError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}

type Listener = () => void;

/** The library's profiles, for the page. */
export class ProfileLibrary {
  /** By name, as the library lists them. */
  profiles: readonly StoredProfile[] = [];
  /** Why the list could not be read; null when it was (or is being) read. */
  problem: string | null = null;
  /** Whether the list was read at least once, so that a profile it lacks is one that is gone. */
  loaded = false;
  private readonly listeners = new Set<Listener>();
  private reading: Promise<void> | null = null;
  private next: Promise<void> | null = null;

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

  /**
   * Reads the list again, and resolves once a read that began after this call has finished: a
   * read already under way may have asked before what the caller just changed, so one more
   * follows it (one for all the callers that came meanwhile).
   */
  refresh(): Promise<void> {
    if (this.reading === null) {
      this.reading = this.read().finally(() => {
        this.reading = null;
      });
      return this.reading;
    }
    this.next ??= this.reading.then(() => {
      this.next = null;
      return this.refresh();
    });
    return this.next;
  }

  private async read(): Promise<void> {
    try {
      bridge();
      this.profiles = await call('profiles.list', {});
      this.problem = null;
      this.loaded = true;
    } catch (error) {
      this.problem = error instanceof Error ? error.message : 'The profiles could not be read.';
    }
    for (const listener of [...this.listeners]) {
      // One listener failing is its own problem: the others, and the read, go on.
      try {
        listener();
      } catch (error) {
        console.error('A listener of the profile library failed:', error);
      }
    }
  }
}
