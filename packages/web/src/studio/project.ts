/**
 * The project the studio edits for one replay (or one difficulty played by Auto): the video's
 * layout, its component theme, the look of its scenes, its time line and which preset it started
 * from, and the video's thumbnail with whose data it shows and its YouTube title and description
 * templates. The preview draws it and an export of it renders it, so that what the studio shows
 * is the video.
 *
 * Projects are kept in the page's storage, one per replay or difficulty (the most recently
 * edited {@link MAX_PROJECTS}), together with the look of the project edited last, which a new
 * project starts from. What was stored is checked again when read; a project that no longer
 * passes (made by another version, missing a field, edited by hand) is dropped and the project
 * starts afresh.
 */

import {
  BUILTIN_PRESETS,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  DEFAULT_YOUTUBE_TEMPLATES,
  SCENE_KINDS,
  applyPreset,
  builtinSceneLooks,
  checkComponentTheme,
  checkThumbnailSource,
  checkTimeline,
  checkVideoLayout,
  checkYoutubeTemplates,
  defaultLayout,
  keptThumbnailDesign,
  pruneSpans,
  resolveLayout,
  resolveSceneLooks,
  sceneChoices,
  templateDesign,
  timelineFromProgram,
} from '@ord/core';
import type {
  ComponentTheme,
  ProgramSettings,
  SceneChoice,
  SceneKind,
  ThumbnailDesign,
  ThumbnailSource,
  Timeline,
  VideoLayout,
  YoutubeTemplates,
} from '@ord/core';
import type { ExportPrefs } from '../export-prefs.ts';
import type { ProjectScenes } from '../playback/video-look.ts';

export interface StudioProject {
  layout: VideoLayout;
  /** The component theme; null for the classic theme with the export settings' accent. */
  theme: ComponentTheme | null;
  /**
   * Each scene's style and options (its card is the style's template); the failure card's is
   * null while it follows the failure effect (see `ProjectScenes`).
   */
  scenes: ProjectScenes;
  timeline: Timeline;
  /** The preset the look started from (`builtin:…` or `profile:…`); null for none. */
  presetId: string | null;
  /** Whether the look was changed since the preset (or the default look) was applied. */
  edited: boolean;
  /** The video's thumbnail. */
  thumbnail: ThumbnailDesign;
  /** Whose data the thumbnail shows. */
  thumbnailSource: ThumbnailSource;
  /** The YouTube title and description, filled in with the thumbnail's data. */
  youtube: YoutubeTemplates;
}

/**
 * The look a project carries from one replay to the next (not its time line, which is the
 * play's, nor its thumbnail's source).
 */
export type ProjectLook = Pick<
  StudioProject,
  'layout' | 'theme' | 'scenes' | 'presetId' | 'edited' | 'thumbnail' | 'youtube'
>;

/** What a new project takes its scenes from. */
export type SceneDefaults = Readonly<ProjectScenes>;

/** A copy of `scenes` that shares nothing with it. */
function copyScenes(scenes: Readonly<ProjectScenes>): ProjectScenes {
  return structuredClone(scenes) as ProjectScenes;
}

/** Most projects kept; the least recently edited go first. */
export const MAX_PROJECTS = 50;

const PROJECTS_KEY = 'ord.projects';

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

/** A scene choice as stored, or null when `value` is not one. */
function readChoice(value: unknown): SceneChoice | null {
  if (typeof value !== 'object' || value === null) return null;
  const { styleId, options } = value as Record<string, unknown>;
  if (typeof styleId !== 'string') return null;
  return { styleId, options: (options ?? {}) as SceneChoice['options'] };
}

/**
 * The scenes stored as `value`, resolved against the application's styles (a style it does not
 * have falls back to the scene's default); null when they are not scenes, or one is missing or
 * stored wrongly. A failure card stored as null, or not at all, follows the failure effect.
 */
function readScenes(value: unknown): ProjectScenes | null {
  if (typeof value !== 'object' || value === null) return null;
  const source = value as Record<string, unknown>;
  const choices = {} as Record<SceneKind, SceneChoice>;
  for (const kind of SCENE_KINDS) {
    const choice = readChoice(source[kind]);
    if (choice !== null) choices[kind] = choice;
    else if (kind === 'failCard') {
      // Resolved like the others, then left to follow the effect.
      choices[kind] = { styleId: 'builtin:failCard.partial', options: {} };
    } else {
      return null;
    }
  }
  const resolved = sceneChoices(resolveSceneLooks(choices, BUILTIN_STYLES).scenes);
  const failCard = readChoice(source.failCard) === null ? null : resolved.failCard;
  return { ...resolved, failCard };
}

/**
 * The thumbnail stored as `value`; one that does not pass keeps what does (its other elements
 * and values).
 */
function readThumbnail(value: unknown): ThumbnailDesign {
  const kept = keptThumbnailDesign(value);
  if (kept === null) {
    console.warn('The thumbnail kept with this project could not be read; it starts again.');
    return templateDesign();
  }
  if (kept.dropped > 0) {
    console.warn(
      `The thumbnail kept with this project had ${kept.dropped} elements or values that could not be read; the rest is kept.`,
    );
  }
  return kept.design;
}

/** The YouTube templates stored as `value`; the default ones when they do not pass. */
function readYoutube(value: unknown): YoutubeTemplates {
  try {
    return checkYoutubeTemplates(value, 'youtube');
  } catch {
    console.warn('The YouTube text kept with this project could not be read; it starts again.');
    return { ...DEFAULT_YOUTUBE_TEMPLATES };
  }
}

/** The thumbnail's source stored as `value`; the project's own play when it is none. */
function readThumbnailSource(value: unknown): ThumbnailSource {
  try {
    checkThumbnailSource(value, 'thumbnailSource');
    return value as ThumbnailSource;
  } catch {
    return { kind: 'project' };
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

/** The look stored as `value`, or null when it does not pass (a field missing included). */
function readLook(value: unknown): ProjectLook | null {
  if (typeof value !== 'object' || value === null) return null;
  const source = value as Record<string, unknown>;
  const layout = readLayout(source.layout);
  const theme = readTheme(source.theme);
  const scenes = readScenes(source.scenes);
  if (
    layout === null ||
    theme === undefined ||
    scenes === null ||
    source.thumbnail === undefined ||
    source.youtube === undefined
  ) {
    return null;
  }
  const stored = typeof source.presetId === 'string' ? source.presetId : null;
  // A built-in preset this version no longer has (or not yet): the look is the user's own now.
  const gone =
    stored?.startsWith('builtin:') === true &&
    !BUILTIN_PRESETS.some((preset) => preset.id === stored);
  return {
    layout,
    theme,
    scenes,
    presetId: gone ? null : stored,
    edited: gone || source.edited === true,
    thumbnail: readThumbnail(source.thumbnail),
    youtube: readYoutube(source.youtube),
  };
}

/** The project stored as `value`, or null when it does not pass. */
function readProject(value: unknown): StudioProject | null {
  const look = readLook(value);
  if (look === null) return null;
  const { timeline, thumbnailSource } = value as Record<string, unknown>;
  try {
    checkTimeline(timeline, 'timeline', new Set(look.layout.elements.map((element) => element.id)));
  } catch {
    return null;
  }
  return {
    ...look,
    timeline: timeline as Timeline,
    thumbnailSource: readThumbnailSource(thumbnailSource),
  };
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

/**
 * The scenes the export settings give: the intro cards centred or to the left, the classic
 * results, and the failure card following the failure effect.
 */
export function settingsScenes(settings: Pick<ExportPrefs, 'scenes'>): ProjectScenes {
  const { failCard: _effect, ...rest } = sceneChoices(builtinSceneLooks(settings.scenes, 'freeze'));
  return { ...rest, failCard: null };
}

/**
 * The failure cards that belong to a failure effect (the FAILED card of the classic one, the
 * partial result of the freeze): a preset naming one keeps the card following the effect.
 */
const EFFECT_CARDS: ReadonlySet<string> = new Set([
  'builtin:failCard.failed',
  'builtin:failCard.partial',
]);

/**
 * The look of a project nobody has edited: the default layout in the classic theme, with
 * `scenes`.
 */
export function defaultLook(scenes: SceneDefaults): ProjectLook {
  return {
    layout: defaultLayout(),
    theme: null,
    scenes: copyScenes(scenes),
    presetId: null,
    edited: false,
    thumbnail: templateDesign(),
    youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
  };
}

/**
 * The project stored under `key`; else a new one with the look of the project edited last and
 * the time line of `program` (the export settings' intro, outro and failure, no cuts). A new
 * project with no look to follow takes `scenes` (the export settings').
 */
export function loadProject(
  key: string,
  program: Readonly<ProgramSettings>,
  scenes: SceneDefaults,
  store: ProjectStorage | null = pageStorage(),
): StudioProject {
  const stored = readStore(store);
  const found = stored.projects.find(([entry]) => entry === key);
  const read = found === undefined ? null : readProject(found[1]);
  if (read !== null) return read;
  const look = readLook(stored.last) ?? defaultLook(scenes);
  const timeline = timelineFromProgram({ ...program, segments: [] });
  return {
    ...look,
    timeline: pruneSpans(timeline, look.layout.elements),
    thumbnailSource: { kind: 'project' },
  };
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
  const { layout, theme, scenes, presetId, edited, thumbnail, youtube } = project;
  try {
    store?.setItem(
      PROJECTS_KEY,
      JSON.stringify({
        projects: projects.slice(-MAX_PROJECTS),
        last: { layout, theme, scenes, presetId, edited, thumbnail, youtube },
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

/**
 * How many of the elements and scenes of the built-in preset `presetId` are not drawn in the
 * style it names (styles that come in later versions): they show in their type's default style,
 * or not at all.
 */
export function presetFallbacks(presetId: string): number {
  const builtin = BUILTIN_PRESETS.find((preset) => preset.id === presetId);
  if (builtin === undefined) return 0;
  const { warnings } = applyPreset(builtin, BUILTIN_STYLES);
  return (
    warnings.elements.filter((warning) => warning.style !== null || warning.dropped).length +
    warnings.scenes.length
  );
}

/** The look the built-in preset `presetId` gives, or null when unknown. */
export function presetLook(
  presetId: string,
): Pick<StudioProject, 'layout' | 'theme' | 'scenes'> | null {
  const builtin = BUILTIN_PRESETS.find((preset) => preset.id === presetId);
  if (builtin === undefined) return null;
  const applied = applyPreset(builtin, BUILTIN_STYLES);
  // The classic theme follows the export settings' accent, as the default look does.
  const classic = JSON.stringify(applied.theme) === JSON.stringify(CLASSIC_THEME);
  const scenes = sceneChoices(applied.scenes);
  return {
    layout: applied.layout,
    theme: classic ? null : applied.theme,
    // A preset's own failure card is chosen; one that belongs to an effect follows it.
    scenes: {
      ...scenes,
      failCard: EFFECT_CARDS.has(scenes.failCard.styleId) ? null : scenes.failCard,
    },
  };
}
