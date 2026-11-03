/**
 * The project the studio edits for one replay (or one difficulty played by Auto): the video's
 * layout, its component theme, the look of its scenes, its time line and which preset it started
 * from, and the video's thumbnail with whose data it shows and its YouTube title and description
 * templates. The preview draws it and an export of it renders it, so that what the studio shows
 * is the video.
 *
 * Projects are kept in the page's storage, one per replay or difficulty (the most recently
 * edited {@link MAX_PROJECTS}), together with which preset or style profile the user chose last
 * (only which: a new project starts from that profile as it is in the library, never from the
 * look of another project, so that what one project is edited into stays with that project). What
 * was stored is checked again when read; a project that no longer passes (made by another
 * version, missing a field, edited by hand) is dropped and the project starts afresh. The stored
 * projects have a format version: another one is dropped whole.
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
  checkVideoLayout,
  checkYoutubeTemplates,
  defaultLayout,
  keptThumbnailDesign,
  resolveLayout,
  resolveSceneLooks,
  sceneChoices,
  templateDesign,
} from '@ord/core';
import type {
  ComponentTheme,
  SceneChoice,
  SceneKind,
  ThumbnailDesign,
  ThumbnailSource,
  VideoLayout,
  YoutubeTemplates,
} from '@ord/core';
import {
  buildEditTimeline,
  editTimelineProblem,
  fitTimelineToPlay,
  timelineAssets,
  timelineEnd,
} from '@ord/core/edit';
import type { EditTimeline, PlayFacts, ProfileTracks, TimelineRules } from '@ord/core/edit';
import type { ExportPrefs } from '../export-prefs.ts';
import { PlayLoadError } from '../playback/load.ts';
import type { ProjectScenes } from '../playback/video-look.ts';

/** The video times of the project's In and Out marks (null: not set). */
export interface InOut {
  in: number | null;
  out: number | null;
}

export interface StudioProject {
  layout: VideoLayout;
  /** The component theme; null for the classic theme with the export settings' accent. */
  theme: ComponentTheme | null;
  /**
   * Each scene's style and options (its card is the style's template); the failure card's is
   * null while it follows the failure effect (see `ProjectScenes`).
   */
  scenes: ProjectScenes;
  /** The video's edit time line. */
  timeline: EditTimeline;
  /** The In and Out marks, video time; not a step of the undo history. */
  inOut: InOut;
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

/** The format of the stored projects; what was stored in another is dropped, not converted. */
export const PROJECTS_VERSION = 1;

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

/** What a stored project keeps besides its look; the time line is checked once the play is known. */
interface KeptProject {
  readonly timeline: unknown;
  readonly inOut: InOut;
  readonly thumbnailSource: ThumbnailSource;
}

/** The marks stored as `value`; unset when they do not pass. */
function readInOut(value: unknown): InOut {
  const none: InOut = { in: null, out: null };
  if (typeof value !== 'object' || value === null) return none;
  const { in: start, out: end } = value as Record<string, unknown>;
  const mark = (x: unknown): number | null =>
    typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null;
  const marks = { in: mark(start), out: mark(end) };
  return marks.in !== null && marks.out !== null && marks.in >= marks.out ? none : marks;
}

/**
 * What the project stored as `value` keeps besides its look. A missing or badly shaped time line is
 * kept as it is: it fails its check once the play is known, and the time line is made again then
 * (the project keeps its own look, as for any time line that does not pass).
 */
function readKept(value: unknown): KeptProject | null {
  if (typeof value !== 'object' || value === null) return null;
  const { timeline, inOut, thumbnailSource } = value as Record<string, unknown>;
  return {
    timeline,
    inOut: readInOut(inOut),
    thumbnailSource: readThumbnailSource(thumbnailSource),
  };
}

/** The preset or style profile the user chose last: its `presetId` and, to name it, its name. */
export interface SelectedPreset {
  readonly id: string;
  readonly name: string;
}

/** The choice stored as `value`; null when it is not one. */
function readSelected(value: unknown): SelectedPreset | null {
  if (typeof value !== 'object' || value === null) return null;
  const { id, name } = value as Record<string, unknown>;
  return typeof id === 'string' && id !== '' && typeof name === 'string' ? { id, name } : null;
}

interface StoredProjects {
  /** By project key, the most recently saved last. */
  projects: [string, unknown][];
  selected: SelectedPreset | null;
}

function readStore(store: ProjectStorage | null): StoredProjects {
  const none: StoredProjects = { projects: [], selected: null };
  try {
    const raw: unknown = JSON.parse(store?.getItem(PROJECTS_KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return none;
    const { version, projects, selected } = raw as Record<string, unknown>;
    if (version !== PROJECTS_VERSION) return none;
    return {
      projects: Array.isArray(projects)
        ? projects.filter(
            (entry): entry is [string, unknown] =>
              Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string',
          )
        : [],
      selected: readSelected(selected),
    };
  } catch {
    return none;
  }
}

function writeStore(store: ProjectStorage | null, stored: StoredProjects): void {
  try {
    store?.setItem(
      PROJECTS_KEY,
      JSON.stringify({
        version: PROJECTS_VERSION,
        projects: stored.projects.slice(-MAX_PROJECTS),
        selected: stored.selected,
      }),
    );
  } catch {
    // Storage may be full or disabled; the project then only lasts this session.
  }
}

/** The preset or profile new projects start from; null (the default look) when none was chosen. */
export function selectedPreset(
  store: ProjectStorage | null = pageStorage(),
): SelectedPreset | null {
  return readStore(store).selected;
}

/** Forgets the preset chosen, so that new projects start from the default look again. */
export function forgetPreset(store: ProjectStorage | null = pageStorage()): void {
  writeStore(store, { ...readStore(store), selected: null });
}

/**
 * Remembers that the user chose `selected` (applied it to a project, or saved the look as it):
 * the projects made from now on start from it, as it is in the library then.
 */
export function rememberPreset(
  selected: SelectedPreset,
  store: ProjectStorage | null = pageStorage(),
): void {
  writeStore(store, { ...readStore(store), selected });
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
 * What a new project starts from beyond the default look: the look of the preset or profile the
 * user chose last, the time line rules and tracks of that profile (null: the settings' rules, no
 * tracks), and what is to be told when it could not be used.
 */
export interface Start {
  readonly look: ProjectLook;
  readonly rules: TimelineRules | null;
  readonly tracks: ProfileTracks | null;
  readonly notice: string | null;
}

/** A project's look and what it keeps besides, read before the play is loaded. */
export interface OpenedProject {
  /** The stored project's look; for a new project the default one until {@link withStart}. */
  readonly look: ProjectLook;
  /** The stored project's time line and marks; null for a project that is new. */
  readonly kept: KeptProject | null;
  readonly thumbnailSource: ThumbnailSource;
  /** Of a new project, laid out by these rules (null: the settings') with these tracks. */
  readonly rules: TimelineRules | null;
  readonly tracks: ProfileTracks | null;
  /** What {@link projectOf} tells about a new project's start. */
  readonly notice: string | null;
}

/**
 * The project stored under `key`; for one that is not stored (or no longer passes), a new one
 * with the default look (with `scenes`), which {@link withStart} gives the look of the preset the
 * user chose last. Nothing but its own storage is read for a stored project: a style profile
 * that was deleted, renamed or changed since does not change it. Its time line is made by
 * {@link projectOf} once the play is known.
 */
export function openProject(
  key: string,
  scenes: SceneDefaults,
  store: ProjectStorage | null = pageStorage(),
): OpenedProject {
  const stored = readStore(store);
  const found = stored.projects.find(([entry]) => entry === key);
  const look = found === undefined ? null : readLook(found[1]);
  const kept = look === null ? null : readKept(found![1]);
  if (look !== null && kept !== null) {
    return {
      look,
      kept,
      thumbnailSource: kept.thumbnailSource,
      rules: null,
      tracks: null,
      notice: null,
    };
  }
  return {
    look: defaultLook(scenes),
    kept: null,
    thumbnailSource: { kind: 'project' },
    rules: null,
    tracks: null,
    notice: null,
  };
}

/** `opened`, a new project, starting from `start`. */
export function withStart(opened: OpenedProject, start: Start): OpenedProject {
  return {
    ...opened,
    look: start.look,
    rules: start.rules,
    tracks: start.tracks,
    notice: start.notice,
  };
}

/** `marks` kept within a video of `end` ms: one past the end is the end, both past it are gone. */
function inOutWithin(marks: InOut, end: number): InOut {
  const start = marks.in !== null && marks.in < end ? marks.in : null;
  const stop = marks.out === null ? null : Math.min(marks.out, end);
  return start !== null && stop !== null && start >= stop
    ? { in: null, out: null }
    : { in: start, out: stop };
}

/** How a project's time line came to be. */
/**
 * How a project's time line came to be: `kept` as stored, `fitted` to a play that changed, `new`
 * for a project with none, `rebuilt` made again because the stored one could not be used.
 */
export type TimelineOrigin = 'kept' | 'fitted' | 'new' | 'rebuilt';

/**
 * Why a stored time line does not pass; null when it does. What the check needs of it (the
 * assets its audio clips name) is read first, so that a badly shaped value is a problem like any
 * other and not an error.
 */
function storedTimelineProblem(
  stored: EditTimeline,
  layout: StudioProject['layout'],
): string | null {
  let assets: ReturnType<typeof timelineAssets>;
  try {
    assets = timelineAssets(stored);
  } catch (error) {
    if (error instanceof TypeError) return 'the stored time line is not shaped like one';
    throw error;
  }
  return editTimelineProblem(stored, { layout, assets });
}

/** What laying a profile's tracks could not do as the profile has it, in words. */
export function layingNotes(laid: { unplaced: number; dropped: number }): string[] {
  const notes: string[] = [];
  if (laid.unplaced > 0) {
    notes.push(
      laid.unplaced === 1
        ? '1 clip could not be placed and is disabled'
        : `${laid.unplaced} clips could not be placed and are disabled`,
    );
  }
  if (laid.dropped > 0) {
    notes.push(
      `${laid.dropped} clip${laid.dropped === 1 ? ' was' : 's were'} left out: the layout does not have its element`,
    );
  }
  return notes;
}

/**
 * The project of a play with `facts`: the stored one with its time line fitted to the play
 * (`fitted` when that changed anything), or, for a new project, one laid out by the rules of the
 * profile it starts from (else `rules`) with that profile's tracks. A stored time line that does
 * not pass is made again from `rules`, without tracks (`rebuilt`): the project keeps its own look
 * and does not go back to a profile. `notes` tell what could not be done as the profile has it.
 * Throws a `PlayLoadError` when no time line can be made for the play.
 */
export function projectOf(
  opened: OpenedProject,
  rules: Readonly<TimelineRules>,
  facts: Readonly<PlayFacts>,
): { project: StudioProject; origin: TimelineOrigin; notes: string[] } {
  const { look, kept, tracks: laidTracks } = opened;
  let notes: string[] = opened.notice === null ? [] : [opened.notice];
  const fresh = (): StudioProject => {
    const laid = { unplaced: 0, dropped: 0 };
    const build = (tracks: ProfileTracks | null): EditTimeline =>
      buildEditTimeline({ rules: opened.rules ?? rules, layout: look.layout, tracks, facts }, laid);
    try {
      let timeline: EditTimeline;
      try {
        timeline = build(laidTracks);
      } catch (error) {
        // Tracks that do not fit this play (a limit) are not the play's problem: its time line
        // is made without them.
        if (!(error instanceof RangeError) || laidTracks === null) throw error;
        timeline = build(null);
        notes = [...notes, `The profile's tracks could not be laid on this play: ${error.message}`];
      }
      notes = [...notes, ...layingNotes(laid)];
      return {
        ...look,
        timeline,
        inOut: { in: null, out: null },
        thumbnailSource: opened.thumbnailSource,
      };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      throw new PlayLoadError(`The timeline of this play cannot be made: ${error.message}`);
    }
  };
  if (kept === null) {
    const project = fresh();
    return { project, origin: 'new', notes };
  }
  try {
    const stored = kept.timeline as EditTimeline;
    const problem = storedTimelineProblem(stored, look.layout);
    if (problem !== null) throw new RangeError(problem);
    const timeline = fitTimelineToPlay(stored, facts);
    const same = JSON.stringify(timeline) === JSON.stringify(stored);
    return {
      project: {
        ...look,
        timeline: same ? stored : timeline,
        inOut: same ? kept.inOut : inOutWithin(kept.inOut, timelineEnd(timeline)),
        thumbnailSource: kept.thumbnailSource,
      },
      origin: same ? 'kept' : 'fitted',
      notes,
    };
  } catch (error) {
    // Only a time line that does not pass or fit is made again (made by another version, edited
    // by hand); anything else is a bug and is not hidden.
    if (!(error instanceof RangeError)) throw error;
    const project = fresh();
    return { project, origin: 'rebuilt', notes };
  }
}

/** Keeps `project` under `key`. */
export function saveProject(
  key: string,
  project: Readonly<StudioProject>,
  store: ProjectStorage | null = pageStorage(),
): void {
  const stored = readStore(store);
  const projects = stored.projects.filter(([entry]) => entry !== key);
  projects.push([key, project]);
  writeStore(store, { ...stored, projects });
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
