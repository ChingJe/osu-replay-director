/**
 * The project the studio edits for one replay (or one difficulty played by Auto): the video's
 * layout, its component theme, its time line and which preset it started from. The preview draws
 * it and an export of it renders it, so that what the studio shows is the video.
 *
 * Projects are kept in the page's storage, one per replay or difficulty (the most recently
 * edited {@link MAX_PROJECTS}), together with the look of the project edited last, which a new
 * project starts from. What was stored is checked again when read; a project that no longer
 * passes (made by another version, edited by hand) is dropped and the project starts afresh.
 */

import {
  BUILTIN_PRESETS,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  applyPreset,
  checkComponentTheme,
  checkTimeline,
  checkVideoLayout,
  defaultLayout,
  resolveLayout,
  timelineFromProgram,
} from '@ord/core';
import type { ComponentTheme, ProgramSettings, Timeline, VideoLayout } from '@ord/core';
import { pruneSpans } from './timeline-edit.ts';

export interface StudioProject {
  layout: VideoLayout;
  /** The component theme; null for the classic theme with the export settings' accent. */
  theme: ComponentTheme | null;
  timeline: Timeline;
  /** The preset the look started from (`builtin:…`, or a user preset's id); null for none. */
  presetId: string | null;
  /** Whether the look was changed since the preset (or the default look) was applied. */
  edited: boolean;
}

/** The look a project carries from one replay to the next (not its time line, which is the play's). */
export type ProjectLook = Pick<StudioProject, 'layout' | 'theme' | 'presetId' | 'edited'>;

/** A preset the user saved from the studio. */
export interface UserPreset {
  id: string;
  name: string;
  layout: VideoLayout;
  theme: ComponentTheme | null;
}

/** Most projects kept; the least recently edited go first. */
export const MAX_PROJECTS = 50;
/** Most presets the user can save. */
export const MAX_USER_PRESETS = 50;

const PROJECTS_KEY = 'ord.projects';
const PRESETS_KEY = 'ord.presets';

/** Minimal `Storage`, so that tests can pass a fake. */
export type ProjectStorage = Pick<Storage, 'getItem' | 'setItem'>;

function pageStorage(): ProjectStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** `layout` resolved against the application's styles, or null when it is not a stored layout. */
function readLayout(value: unknown): VideoLayout | null {
  try {
    checkVideoLayout(value, 'layout', null);
    return resolveLayout(value as VideoLayout, BUILTIN_STYLES).layout;
  } catch {
    return null;
  }
}

function readTheme(value: unknown): ComponentTheme | null | undefined {
  if (value === null) return null;
  try {
    checkComponentTheme(value, 'theme');
    return value as ComponentTheme;
  } catch {
    return undefined;
  }
}

/** The look stored as `value`, or null when it does not pass. */
function readLook(value: unknown): ProjectLook | null {
  if (typeof value !== 'object' || value === null) return null;
  const source = value as Record<string, unknown>;
  const layout = readLayout(source.layout);
  const theme = readTheme(source.theme);
  if (layout === null || theme === undefined) return null;
  const presetId = typeof source.presetId === 'string' ? source.presetId : null;
  return { layout, theme, presetId, edited: source.edited === true };
}

/** The project stored as `value`, or null when it does not pass. */
function readProject(value: unknown): StudioProject | null {
  const look = readLook(value);
  if (look === null) return null;
  const timeline = (value as Record<string, unknown>).timeline;
  try {
    checkTimeline(timeline, 'timeline', new Set(look.layout.elements.map((element) => element.id)));
  } catch {
    return null;
  }
  return { ...look, timeline: timeline as Timeline };
}

interface StoredProjects {
  /** By project key, the most recently saved last. */
  projects: [string, unknown][];
  last: unknown;
}

function readStore(store: ProjectStorage | null): StoredProjects {
  try {
    const raw: unknown = JSON.parse(store?.getItem(PROJECTS_KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return { projects: [], last: null };
    const { projects, last } = raw as Record<string, unknown>;
    return {
      projects: Array.isArray(projects)
        ? projects.filter(
            (entry): entry is [string, unknown] =>
              Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string',
          )
        : [],
      last: last ?? null,
    };
  } catch {
    return { projects: [], last: null };
  }
}

/** The look of a project nobody has edited: the default layout in the classic theme. */
export function defaultLook(): ProjectLook {
  return { layout: defaultLayout(), theme: null, presetId: null, edited: false };
}

/**
 * The project stored under `key`; else a new one with the look of the project edited last and
 * the time line of `program` (the export settings' intro, outro and failure, no cuts).
 */
export function loadProject(
  key: string,
  program: Readonly<ProgramSettings>,
  store: ProjectStorage | null = pageStorage(),
): StudioProject {
  const stored = readStore(store);
  const found = stored.projects.find(([entry]) => entry === key);
  const project = found === undefined ? null : readProject(found[1]);
  if (project !== null) return project;
  const look = readLook(stored.last) ?? defaultLook();
  const timeline = timelineFromProgram({ ...program, segments: [] });
  return { ...look, timeline: pruneSpans(timeline, look.layout.elements) };
}

/** Keeps `project` under `key`, and its look for the next new project. */
export function saveProject(
  key: string,
  project: Readonly<StudioProject>,
  store: ProjectStorage | null = pageStorage(),
): void {
  const stored = readStore(store);
  const projects = stored.projects.filter(([entry]) => entry !== key);
  projects.push([key, project]);
  const { layout, theme, presetId, edited } = project;
  try {
    store?.setItem(
      PROJECTS_KEY,
      JSON.stringify({
        projects: projects.slice(-MAX_PROJECTS),
        last: { layout, theme, presetId, edited },
      }),
    );
  } catch {
    // Storage may be full or disabled; the project then only lasts this session.
  }
}

/** The keys projects are kept under: a replay's id, or the difficulty Auto plays. */
export const projectKey = {
  replay: (replayId: string): string => `replay:${replayId}`,
  auto: (setId: string, filename: string): string => `auto:${setId}/${filename}`,
};

/** The presets last read, with the stored text they were read from. */
let readPresets: { readonly text: string; readonly presets: readonly UserPreset[] } | null = null;

/**
 * The presets the user saved, oldest first; those that no longer pass are left out. Checking
 * them is not cheap: they are read again only when what is stored changed.
 */
export function loadUserPresets(
  store: ProjectStorage | null = pageStorage(),
): readonly UserPreset[] {
  let text: string;
  try {
    text = store?.getItem(PRESETS_KEY) ?? '[]';
  } catch {
    return [];
  }
  if (readPresets?.text === text) return readPresets.presets;
  const presets = parseUserPresets(text);
  readPresets = { text, presets };
  return presets;
}

function parseUserPresets(text: string): UserPreset[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const presets: UserPreset[] = [];
  for (const entry of raw.slice(0, MAX_USER_PRESETS)) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { id, name } = entry as Record<string, unknown>;
    const look = readLook(entry);
    if (typeof id !== 'string' || typeof name !== 'string' || look === null) continue;
    presets.push({ id, name: name.slice(0, 80), layout: look.layout, theme: look.theme });
  }
  return presets;
}

/**
 * Saves the look of `project` as the user's preset `name` (in place of one of the same name);
 * returns its id, or null when the user already has as many presets as are kept.
 */
export function saveUserPreset(
  name: string,
  look: Pick<StudioProject, 'layout' | 'theme'>,
  store: ProjectStorage | null = pageStorage(),
): string | null {
  const presets = loadUserPresets(store);
  const existing = presets.find((preset) => preset.name === name);
  if (existing === undefined && presets.length >= MAX_USER_PRESETS) return null;
  let n = presets.length + 1;
  while (presets.some((preset) => preset.id === `user:${n}`)) n++;
  const id = existing?.id ?? `user:${n}`;
  const preset: UserPreset = { id, name, layout: structuredClone(look.layout), theme: look.theme };
  const next =
    existing === undefined
      ? [...presets, preset]
      : presets.map((entry) => (entry.id === id ? preset : entry));
  try {
    store?.setItem(PRESETS_KEY, JSON.stringify(next));
  } catch {
    return null;
  }
  return id;
}

/**
 * How many of the elements of the built-in preset `presetId` are not drawn in the style it names
 * (styles that come in later versions): they show in their type's default style, or not at all.
 */
export function presetFallbacks(presetId: string): number {
  const builtin = BUILTIN_PRESETS.find((preset) => preset.id === presetId);
  if (builtin === undefined) return 0;
  return applyPreset(builtin, BUILTIN_STYLES).warnings.elements.filter(
    (warning) => warning.style !== null || warning.dropped,
  ).length;
}

/** The look `presetId` gives (a built-in preset, or one of `userPresets`), or null when unknown. */
export function presetLook(
  presetId: string,
  userPresets: readonly UserPreset[],
): Pick<StudioProject, 'layout' | 'theme'> | null {
  const builtin = BUILTIN_PRESETS.find((preset) => preset.id === presetId);
  if (builtin !== undefined) {
    const applied = applyPreset(builtin, BUILTIN_STYLES);
    // The classic theme follows the export settings' accent, as the default look does.
    const classic = JSON.stringify(applied.theme) === JSON.stringify(CLASSIC_THEME);
    return { layout: applied.layout, theme: classic ? null : applied.theme };
  }
  const user = userPresets.find((preset) => preset.id === presetId);
  return user === undefined ? null : { layout: structuredClone(user.layout), theme: user.theme };
}
