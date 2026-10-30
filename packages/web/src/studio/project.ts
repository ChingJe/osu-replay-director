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
 * passes (made by another version, edited by hand) is dropped and the project starts afresh. A
 * project kept before projects had scenes of their own takes the scenes the export settings gave
 * it then, once, and is kept with them.
 */

import {
  BUILTIN_PRESETS,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  DEFAULT_SCENE_STYLE,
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
  /** The preset the look started from (`builtin:…`, or a user preset's id); null for none. */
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

/** A preset the user saved from the studio before presets were style profiles of the library. */
export interface UserPreset {
  id: string;
  name: string;
  layout: VideoLayout;
  theme: ComponentTheme | null;
  /** Null for a preset saved before presets kept the scenes: applying it leaves them as they are. */
  scenes: ProjectScenes | null;
}

/** What a new project, or one kept without scenes, takes its scenes from. */
export type SceneDefaults = Readonly<ProjectScenes>;

/** A copy of `scenes` that shares nothing with it. */
function copyScenes(scenes: Readonly<ProjectScenes>): ProjectScenes {
  return structuredClone(scenes) as ProjectScenes;
}

/** Most projects kept; the least recently edited go first. */
export const MAX_PROJECTS = 50;
/** Most presets the user could save. */
const MAX_USER_PRESETS = 50;

const PROJECTS_KEY = 'ord.projects';
const PRESETS_KEY = 'ord.presets';
/** The presets that became style profiles: what each old id names now. */
const MOVED_PRESETS_KEY = 'ord.movedPresets';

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
 * have falls back to the scene's default); null when they are not scenes. A failure card stored
 * as null, or not at all, follows the failure effect; another scene stored wrongly, or not at
 * all, takes the one of `defaults` (and `complete` says so).
 */
function readScenes(
  value: unknown,
  defaults: SceneDefaults,
): { scenes: ProjectScenes; complete: boolean } | null {
  if (typeof value !== 'object' || value === null) return null;
  const source = value as Record<string, unknown>;
  const choices = {} as Record<SceneKind, SceneChoice>;
  let complete = true;
  for (const kind of SCENE_KINDS) {
    const choice = readChoice(source[kind]);
    if (choice !== null) choices[kind] = choice;
    else if (kind === 'failCard') {
      // Resolved like the others, then left to follow the effect.
      choices[kind] = { styleId: 'builtin:failCard.partial', options: {} };
    } else {
      choices[kind] = { ...defaults[kind], options: { ...defaults[kind].options } };
      complete = false;
    }
  }
  const resolved = sceneChoices(resolveSceneLooks(choices, BUILTIN_STYLES).scenes);
  const failCard = readChoice(source.failCard) === null ? null : resolved.failCard;
  return { scenes: { ...resolved, failCard }, complete };
}

/**
 * The thumbnail stored as `value`: the default template's when there is none (a project kept
 * before thumbnails); one that does not pass keeps what does (its other elements and values).
 */
function readThumbnail(value: unknown): ThumbnailDesign {
  if (value === undefined) return templateDesign();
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

/**
 * The YouTube templates stored as `value`: the default ones when there are none (a project kept
 * before them) or they do not pass.
 */
function readYoutube(value: unknown): YoutubeTemplates {
  if (value === undefined) return { ...DEFAULT_YOUTUBE_TEMPLATES };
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

/**
 * A look as stored: without scenes when it was kept before projects had them; `complete` is
 * false when some of its scenes were missing and taken from the defaults.
 */
type StoredLook = Omit<ProjectLook, 'scenes'> & {
  scenes: ProjectScenes | null;
  complete: boolean;
};

/**
 * The look stored as `value`, or null when it does not pass; scenes missing from it are taken
 * from `defaults`.
 */
function readLook(
  value: unknown,
  defaults: SceneDefaults,
  moved: Readonly<Record<string, string>> = {},
): StoredLook | null {
  if (typeof value !== 'object' || value === null) return null;
  const source = value as Record<string, unknown>;
  const layout = readLayout(source.layout);
  const theme = readTheme(source.theme);
  if (layout === null || theme === undefined) return null;
  const named = typeof source.presetId === 'string' ? source.presetId : null;
  // A preset of the page's storage that became a style profile names the profile.
  const stored = named !== null && Object.hasOwn(moved, named) ? moved[named]! : named;
  // A built-in preset this version no longer has (or not yet): the look is the user's own now.
  const gone =
    stored?.startsWith('builtin:') === true &&
    !BUILTIN_PRESETS.some((preset) => preset.id === stored);
  const presetId = gone ? null : stored;
  // Scenes stored as null (a user preset saved before presets kept them) are none.
  const read = source.scenes == null ? null : readScenes(source.scenes, defaults);
  if (read === null && source.scenes != null) return null;
  return {
    layout,
    theme,
    scenes: read?.scenes ?? null,
    complete: read?.complete ?? false,
    presetId,
    edited: gone || source.edited === true,
    thumbnail: readThumbnail(source.thumbnail),
    youtube: readYoutube(source.youtube),
  };
}

/** `look` with `scenes` when it has none of its own. */
function withScenes(look: StoredLook, scenes: SceneDefaults): ProjectLook {
  const { layout, theme, presetId, edited, thumbnail, youtube } = look;
  const own = look.scenes ?? copyScenes(scenes);
  return { layout, theme, scenes: own, presetId, edited, thumbnail, youtube };
}

/** The project stored as `value`, or null when it does not pass. */
function readProject(
  value: unknown,
  defaults: SceneDefaults,
  moved: Readonly<Record<string, string>>,
): (StoredLook & Pick<StudioProject, 'timeline' | 'thumbnailSource'>) | null {
  const look = readLook(value, defaults, moved);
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

/** The scenes a user preset kept without some of them takes for those (the scenes' defaults). */
const PRESET_SCENE_DEFAULTS: SceneDefaults = settingsScenes({ scenes: DEFAULT_SCENE_STYLE });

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
 * the time line of `program` (the export settings' intro, outro and failure, no cuts). A project
 * or a last look kept without scenes takes `scenes` (the export settings'), and a project is kept
 * again with them, so that it keeps them from then on.
 */
export function loadProject(
  key: string,
  program: Readonly<ProgramSettings>,
  scenes: SceneDefaults,
  store: ProjectStorage | null = pageStorage(),
): StudioProject {
  const stored = readStore(store);
  const moved = readMovedPresets(store);
  const found = stored.projects.find(([entry]) => entry === key);
  const read = found === undefined ? null : readProject(found[1], scenes, moved);
  if (read !== null) {
    const project = {
      ...withScenes(read, scenes),
      timeline: read.timeline,
      thumbnailSource: read.thumbnailSource,
    };
    if (read.scenes === null || !read.complete) replaceStored(store, stored, key, project);
    return project;
  }
  const last = readLook(stored.last, scenes, moved);
  const look = last === null ? defaultLook(scenes) : withScenes(last, scenes);
  const timeline = timelineFromProgram({ ...program, segments: [] });
  return {
    ...look,
    timeline: pruneSpans(timeline, look.layout.elements),
    thumbnailSource: { kind: 'project' },
  };
}

/**
 * Every SHA-256 the kept projects and presets hold (the pictures of their elements), read as
 * text so that nothing that may name a file of the library is missed, whatever its shape.
 */
export function storedAssetHashes(store: ProjectStorage | null = pageStorage()): Set<string> {
  const hashes = new Set<string>();
  for (const key of [PROJECTS_KEY, PRESETS_KEY]) {
    let text: string | null = null;
    try {
      text = store?.getItem(key) ?? null;
    } catch {
      // Storage may be disabled: it holds nothing then.
    }
    for (const [hash] of (text ?? '').matchAll(/[0-9a-f]{64}/g)) hashes.add(hash);
  }
  return hashes;
}

/** Keeps `project` in place of what is stored under `key`, leaving the order and the last look. */
function replaceStored(
  store: ProjectStorage | null,
  stored: StoredProjects,
  key: string,
  project: StudioProject,
): void {
  const projects = stored.projects.map(([entry, value]): [string, unknown] =>
    entry === key ? [entry, project] : [entry, value],
  );
  try {
    store?.setItem(PROJECTS_KEY, JSON.stringify({ projects, last: stored.last }));
  } catch {
    // Storage may be full or disabled: it is read the same way next time.
  }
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

/** The presets last read, with the stored text they were read from. */
let readPresets: { readonly text: string; readonly presets: readonly UserPreset[] } | null = null;

/**
 * The presets the user saved before presets were style profiles, oldest first; those that no
 * longer pass are left out. Checking them is not cheap: they are read again only when what is
 * stored changed.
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
    const look = readLook(entry, PRESET_SCENE_DEFAULTS);
    if (typeof id !== 'string' || typeof name !== 'string' || look === null) continue;
    presets.push({
      id,
      name: name.slice(0, 80),
      layout: look.layout,
      theme: look.theme,
      scenes: look.scenes,
    });
  }
  return presets;
}

/**
 * Records that the preset `presetId` kept in the page's storage is now `movedTo` (a style profile
 * of the library): the preset is taken out of the storage, and projects that name it name
 * `movedTo` from then on when they are read (one being edited meanwhile may still be saved with
 * the old id). Done for each preset as soon as it is moved, so that moving them again after a
 * failure moves only the rest.
 */
export function movedPreset(
  presetId: string,
  movedTo: string,
  store: ProjectStorage | null = pageStorage(),
): void {
  try {
    const ids = { ...readMovedPresets(store), [presetId]: movedTo };
    store?.setItem(MOVED_PRESETS_KEY, JSON.stringify(ids));
    const raw: unknown = JSON.parse(store?.getItem(PRESETS_KEY) ?? '[]');
    const left = Array.isArray(raw)
      ? raw.filter((entry) => (entry as { id?: unknown } | null)?.id !== presetId)
      : [];
    store?.setItem(PRESETS_KEY, JSON.stringify(left));
  } catch {
    // Storage may be full or disabled: the preset is moved again next time.
  }
}

/** What the presets that became profiles became, by their old id. */
function readMovedPresets(store: ProjectStorage | null): Record<string, string> {
  try {
    const raw: unknown = JSON.parse(store?.getItem(MOVED_PRESETS_KEY) ?? '{}');
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  } catch {
    return {};
  }
}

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

/**
 * The look `presetId` gives (a built-in preset, or one of `userPresets`), or null when unknown:
 * its layout, theme and scenes (a user preset saved without scenes gives none: the project keeps
 * its own).
 */
export function presetLook(
  presetId: string,
  userPresets: readonly UserPreset[],
): (Pick<StudioProject, 'layout' | 'theme'> & Partial<Pick<StudioProject, 'scenes'>>) | null {
  const builtin = BUILTIN_PRESETS.find((preset) => preset.id === presetId);
  if (builtin !== undefined) {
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
  const user = userPresets.find((preset) => preset.id === presetId);
  if (user === undefined) return null;
  const look = { layout: structuredClone(user.layout), theme: user.theme };
  return user.scenes === null ? look : { ...look, scenes: copyScenes(user.scenes) };
}
