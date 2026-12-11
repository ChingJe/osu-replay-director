// Helpers of the end-to-end tests that read what the app saved: the projects (files of the
// library) and the prefs (the settings files). The page writes them a moment after a change; a
// helper has the page write what is waiting first (the test build exposes `__ordTestFlush`).
import { newProjectId } from '@ord/core';
import type { ProjectMeta, StoredLayoutPreset } from '@ord/core';
import type { EditTimeline, VideoTrack } from '@ord/core/edit';
import type { Page } from 'playwright';
import { parsePrefs } from '../packages/web/src/prefs/prefs.ts';
import { invoke } from './launch.ts';
import { untilValue } from './timing.ts';
import type { UntilValueOptions } from './timing.ts';

/** Has the page write the projects and prefs that are still waiting. */
export async function flushSaves(page: Page): Promise<void> {
  await page.evaluate(() => window.__ordTestFlush?.());
}

/** The parts of a saved project the tests read. */
export interface SavedProjectData {
  timeline: EditTimeline;
  inOut: { in: number | null; out: number | null };
  /** The loudness measured for the mix, with the mix's key; null before it is measured. */
  loudness: { key: string; lufs: number | null; peak: number } | null;
  [field: string]: unknown;
}

/** A project the page keeps: its id (null for a draft with no file), what the list shows of it, and the project. */
export interface SavedProject {
  id: string | null;
  meta: ProjectMeta;
  project: SavedProjectData;
}

/** The project saved last, read from its file (not from the open play); null when there is none. */
export async function newestStoredProject(page: Page): Promise<SavedProject | null> {
  await flushSaves(page);
  const [latest] = await invoke(page, 'projects.list', {});
  if (latest === undefined || latest.damaged) return null;
  const stored = await invoke(page, 'projects.get', { id: latest.id });
  if (stored.status !== 'ok') return null;
  return { id: latest.id, meta: stored.meta, project: stored.project as SavedProjectData };
}

/**
 * The project of the play open now (what the page keeps for it: its file, or, while it has none
 * because it was not changed, the project as the studio has it), else the project saved last;
 * null when there is none.
 */
export async function lastSavedProject(page: Page): Promise<SavedProject | null> {
  await flushSaves(page);
  const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
  if (live !== null) {
    const kept = live.id === null ? null : await invoke(page, 'projects.get', { id: live.id });
    if (kept?.status === 'ok') {
      return { id: live.id, meta: kept.meta, project: kept.project as SavedProjectData };
    }
    return { id: live.id, meta: live.meta, project: live.project as SavedProjectData };
  }
  return newestStoredProject(page);
}

/** The project saved last; throws when none is. */
export async function savedProject(page: Page): Promise<SavedProject> {
  const saved = await lastSavedProject(page);
  if (saved === null) throw new Error('No project is saved');
  return saved;
}

/**
 * Waits until `check` takes the project saved last (the page writes a moment after a change),
 * and returns it.
 */
export async function savedProjectWhen(
  page: Page,
  check: (saved: SavedProject) => boolean,
  options?: UntilValueOptions,
): Promise<SavedProject> {
  const saved = await untilValue(
    () => lastSavedProject(page),
    (now) => now !== null && check(now),
    options,
  );
  return saved!;
}

/** Changes the project saved last with `patch`, as a file edited by hand would be. */
export async function patchSavedProject(
  page: Page,
  patch: (project: SavedProjectData) => void,
): Promise<void> {
  const saved = await savedProject(page);
  patch(saved.project);
  // A play not changed yet is a draft with no file: the patched project is made as one (the
  // play opens with it, as the version saved last).
  await invoke(page, 'projects.save', {
    id: saved.id ?? newProjectId(),
    meta: saved.meta,
    project: saved.project,
    create: saved.id === null,
  });
}

/** The prefs as the app saved them: the portable and the machine settings put together. */
export async function savedPrefs(page: Page): Promise<Record<string, unknown>> {
  await flushSaves(page);
  const { portable, machine } = await invoke(page, 'settings.read', {});
  const overlay = (base: unknown, over: unknown): unknown => {
    const isObject = (value: unknown): value is Record<string, unknown> =>
      typeof value === 'object' && value !== null && !Array.isArray(value);
    if (!isObject(base) || !isObject(over)) return over === undefined ? base : over;
    const merged: Record<string, unknown> = { ...base };
    for (const [key, value] of Object.entries(over)) merged[key] = overlay(base[key], value);
    return merged;
  };
  return overlay(portable ?? {}, machine ?? {}) as Record<string, unknown>;
}

/**
 * The prefs as the app has them: the stored ones (see `savedPrefs`) with every setting the files
 * leave out, because it is the default, filled in. The files hold only what the user changed.
 */
export async function effectivePrefs(page: Page): Promise<Record<string, unknown>> {
  const stored = await savedPrefs(page);
  return { ...stored, ...parsePrefs(stored) };
}

/**
 * The layout preset saved as `name`. The save dialog closes when the choice is made and the
 * preset is written a moment after, so this waits for it to be listed.
 */
export async function layoutPresetNamed(
  page: Page,
  name: string,
  options?: UntilValueOptions,
): Promise<StoredLayoutPreset> {
  const found = await untilValue(
    async () =>
      (await invoke(page, 'layoutPresets.list', {})).find(
        (entry) => entry.layoutPreset.manifest.name === name,
      ),
    (entry) => entry !== undefined,
    options,
  );
  return found!;
}

/** The video track `id` of `timeline`; the track must exist. */
export function trackOf(timeline: EditTimeline, id: string): VideoTrack {
  return timeline.video.find((track) => track.id === id)!;
}

/**
 * The board data (what a clip ranks the play by, how many scores it lists and which mods' scores)
 * of a clip or thumbnail whose options are at their defaults; it is stored next to the style's own
 * options.
 */
export const BOARD_DATA_DEFAULTS = {
  order: 'pp',
  boardSize: '100',
  modsMode: 'global',
  modsCombos: '',
  modsHd: true,
  modsSd: true,
  modsPf: true,
} as const;
