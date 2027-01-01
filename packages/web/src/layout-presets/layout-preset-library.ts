/**
 * The user's layout presets as the page knows them: the library's list (kept up to date by the
 * `layoutPresets.changed` event), and the calls that change it. A project names the layout preset it was
 * made with as `layoutPreset:<id>`.
 */

import { kindOfLayoutPreset } from '@ord/core';
import { sameKind } from '@ord/core/edit';
import type { VideoKind } from '@ord/core/edit';
import type { LayoutPreset, NewerLayoutPreset, StoredLayoutPreset } from '@ord/core';
import { IpcCallError, bridge, call, onEvent } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { logToApp } from '../page-log.ts';

/** The prefix of a project's `layoutPresetId` that names a layout preset of the library. */
const LAYOUT_PRESET_PREFIX = 'layoutPreset:';

/** The `layoutPresetId` a project made with the layout preset `id` keeps. */
export function layoutPresetKey(id: string): string {
  return `${LAYOUT_PRESET_PREFIX}${id}`;
}

/** The layout preset id a project's `layoutPresetId` names; null when it names none. */
export function layoutPresetIdOf(layoutPresetId: string | null): string | null {
  return layoutPresetId?.startsWith(LAYOUT_PRESET_PREFIX) === true
    ? layoutPresetId.slice(LAYOUT_PRESET_PREFIX.length)
    : null;
}

/** Reads the library's layout preset `id`; null when the library has none of that id. */
export async function readLayoutPreset(id: string): Promise<LayoutPreset | null> {
  try {
    return (await call('layoutPresets.get', { id })).layoutPreset;
  } catch (error) {
    if (error instanceof IpcCallError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}

type Listener = () => void;

/** The library's layout presets, for the page. */
export class LayoutPresetLibrary {
  /** By name, as the library lists them. */
  layoutPresets: readonly StoredLayoutPreset[] = [];
  /** Those of the library's folder that a newer version wrote: shown, and of no use here. */
  newer: readonly NewerLayoutPreset[] = [];
  /** Why the list could not be read; null when it was (or is being) read. */
  problem: string | null = null;
  /** Whether the list was read at least once, so that a layout preset it lacks is one that is gone. */
  loaded = false;
  private readonly listeners = new Set<Listener>();
  private reading: Promise<void> | null = null;
  private next: Promise<void> | null = null;

  constructor() {
    onEvent(window.ord, 'layoutPresets.changed', () => void this.refresh());
  }

  /** Calls `listener` whenever the list changes; returns what stops it. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The layout preset a project's `layoutPresetId` names, if the library has it. */
  find(layoutPresetId: string | null): StoredLayoutPreset | null {
    const id = layoutPresetIdOf(layoutPresetId);
    return id === null ? null : (this.layoutPresets.find((entry) => entry.id === id) ?? null);
  }

  /**
   * The user's layout preset for videos of `kind` called `name` (case and the spaces around it do
   * not count), if any.
   */
  findByName(name: string, kind: VideoKind): StoredLayoutPreset | null {
    const wanted = name.trim().toLowerCase();
    if (wanted === '') return null;
    return (
      this.layoutPresets.find(
        ({ layoutPreset }) =>
          layoutPreset.manifest.name.trim().toLowerCase() === wanted &&
          sameKind(kindOfLayoutPreset(layoutPreset), kind),
      ) ?? null
    );
  }

  /** Why a look of `kind` cannot be saved as `name`; null when it can. */
  nameRefusal(name: string, kind: VideoKind): string | null {
    if (this.findByName(name, kind) !== null) return null;
    const vertical = kind.shape === 'horizontal';
    const other = { ...kind, shape: vertical ? 'vertical' : 'horizontal' } as const;
    if (this.findByName(name, other) === null) return null;
    const what = vertical
      ? 'a vertical layout preset, listed only in 9:16 projects'
      : 'a horizontal layout preset';
    return `“${name.trim()}” is the name of ${what}. Choose another name.`;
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
      const newer = call('layoutPresets.listNewer', {}).catch((error: unknown) => {
        logToApp('warn', 'The layout presets of a newer version could not be listed.', error);
        return [];
      });
      this.layoutPresets = await call('layoutPresets.list', {});
      this.newer = await newer;
      this.problem = null;
      this.loaded = true;
    } catch (error) {
      logToApp('error', 'The layout presets could not be read.', error);
      this.problem = describeError(error);
    }
    for (const listener of [...this.listeners]) {
      // One listener failing is its own problem: the others, and the read, go on.
      try {
        listener();
      } catch (error) {
        console.error('A listener of the layout preset library failed:', error);
      }
    }
  }
}
