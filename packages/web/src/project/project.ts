/**
 * The project the studio edits for one replay (or one difficulty played by Auto): the video's
 * layout, its component theme, the look of its scenes, its time line and which layout preset it started
 * from, and the video's thumbnail with whose data it shows and its YouTube title and description
 * templates. The preview draws it and an export of it renders it, so that what the studio shows
 * is the video.
 *
 * Projects are kept by the main process, one file per replay or difficulty in the library folder
 * (see `project-files.ts`). A new project starts from the built-in or saved layout preset the user chose
 * last (`prefs-store.ts`) as it is in the library, never from the look of another project, so
 * that what one project is edited into stays with that project. What was stored is checked again
 * when read; a project that no longer passes (made by another version, missing a field, edited
 * by hand) is dropped and the project starts afresh, which the user is told.
 */

import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  DEFAULT_YOUTUBE_TEMPLATES,
  SCENE_KINDS,
  applyBuiltinLayoutPreset,
  checkAssetRefs,
  checkComponentTheme,
  checkGameplayLook,
  checkThumbnailSource,
  checkVideoLayout,
  checkYoutubeTemplates,
  defaultLayout,
  keptThumbnailDesign,
  parseLibraryId,
  readExportLoudness,
  resolveLayout,
  resolveSceneLooks,
  sceneStyleTiming,
  sameData,
  newThumbnailDesign,
} from '@ord/core';
import type {
  AssetRef,
  ComponentTheme,
  ExportLoudness,
  GameplayLook,
  ProjectPlay,
  SceneChoice,
  SceneKind,
  ThumbnailDesign,
  ThumbnailSource,
  VideoLayout,
  YoutubeTemplates,
} from '@ord/core';
import {
  buildEditTimeline,
  DEFAULT_BACKGROUNDS,
  editTimelineProblem,
  fitTimelineToPlay,
  timelineAssets,
  timelineEnd,
  withCardBackgrounds,
} from '@ord/core/edit';
import type {
  BackgroundDefaults,
  BackgroundLook,
  EditTimeline,
  PlayFacts,
  LayoutPresetTracks,
  TimelineRules,
} from '@ord/core/edit';
import { PlayLoadError } from '../playback/load.ts';
import { gameplayLook } from '../prefs/gameplay-look.ts';
import { DEFAULT_PREFS } from '../prefs/prefs.ts';
import type { Prefs } from '../prefs/prefs.ts';
import type { ProjectScenes } from '../playback/video-look.ts';
import { currentStyles, installedPacks } from '../render/pack/installed-packs.ts';

/** The video times of the project's In and Out marks (null: not set). */
export interface InOut {
  in: number | null;
  out: number | null;
}

/** The loudness measured for a mix, as the project file keeps it (and an export job carries it). */
export type StoredLoudness = ExportLoudness;

export interface StudioProject {
  layout: VideoLayout;
  /** The component theme; null for the classic theme with the export settings' accent. */
  theme: ComponentTheme | null;
  /** Each scene's style and options (its card is the style's template). */
  scenes: ProjectScenes;
  /** The library id of the skin the video is drawn with. */
  skinId: string;
  /**
   * How the gameplay looks (cursor size, whether 300s show, and what of the beatmap's own skin,
   * colours and hit sounds is ignored). The project keeps it, so that its video is the same
   * whatever the player's settings become.
   */
  gameplay: GameplayLook;
  /** The video's edit time line. */
  timeline: EditTimeline;
  /** The In and Out marks, video time; not a step of the undo history. */
  inOut: InOut;
  /**
   * The loudness the preview measured for the mix of the video, with the key of that mix (what
   * `mixKey` says), so that opening the project again brings the sound to the loudness target at
   * once and an export of the whole video need not measure it again. Not a step of the undo history.
   */
  loudness: StoredLoudness | null;
  /**
   * The project's media list: the library files the user put in the project, in the order they
   * came, each once (see `media-list.ts`). Only names files of the library; an export looks at
   * the files the video uses, not at this list.
   */
  media: AssetRef[];
  /** The layout preset the look started from (`builtin:…` or `layoutPreset:…`); null for none. */
  layoutPresetId: string | null;
  /** Whether the look was changed since the layout preset (or the default look) was applied. */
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
  | 'layout'
  | 'theme'
  | 'scenes'
  | 'skinId'
  | 'gameplay'
  | 'layoutPresetId'
  | 'edited'
  | 'thumbnail'
  | 'youtube'
>;

/** The skin and gameplay look a new project takes: the player's choices now. */
export function skinOfPrefs(
  prefs: Pick<Prefs, 'skinId' | 'playback' | 'showHit300'>,
): Pick<StudioProject, 'skinId' | 'gameplay'> {
  return { skinId: prefs.skinId, gameplay: gameplayLook(prefs) };
}

/** The skin id stored as `value`, or null when it is not a library id. */
function readSkinId(value: unknown): string | null {
  return typeof value === 'string' && parseLibraryId(value) !== null ? value : null;
}

/** The gameplay look stored as `value`, or null when it does not pass. */
function readGameplay(value: unknown): GameplayLook | null {
  try {
    checkGameplayLook(value, 'gameplay');
    return structuredClone(value as GameplayLook);
  } catch {
    return null;
  }
}

/** What a new project takes its scenes from. */
export type SceneDefaults = Readonly<ProjectScenes>;

/** A copy of `scenes` that shares nothing with it. */
function copyScenes(scenes: Readonly<ProjectScenes>): ProjectScenes {
  return structuredClone(scenes) as ProjectScenes;
}

/** `layout` resolved against the application's styles, or null when it is not a stored layout. */
function readLayout(value: unknown): VideoLayout | null {
  try {
    checkVideoLayout(value, 'layout', null);
    return resolveLayout(value as VideoLayout, currentStyles()).layout;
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
 * stored wrongly.
 */
function readScenes(value: unknown): ProjectScenes | null {
  if (typeof value !== 'object' || value === null) return null;
  const source = value as Record<string, unknown>;
  const choices = {} as Record<SceneKind, SceneChoice>;
  for (const kind of SCENE_KINDS) {
    const choice = readChoice(source[kind]);
    if (choice === null) return null;
    choices[kind] = choice;
  }
  return resolveSceneLooks(choices, currentStyles()).scenes;
}

/**
 * The thumbnail stored as `value`; one that does not pass keeps what does (its other layers
 * and values).
 */
function readThumbnail(value: unknown): ThumbnailDesign {
  const kept = keptThumbnailDesign(value);
  if (kept === null) {
    console.warn('The thumbnail kept with this project could not be read; it starts again.');
    return newThumbnailDesign();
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
  const skinId = readSkinId(source.skinId);
  const gameplay = readGameplay(source.gameplay);
  if (
    layout === null ||
    theme === undefined ||
    scenes === null ||
    skinId === null ||
    gameplay === null ||
    source.thumbnail === undefined ||
    source.youtube === undefined
  ) {
    return null;
  }
  const stored = typeof source.layoutPresetId === 'string' ? source.layoutPresetId : null;
  // A built-in layout preset this version no longer has (or not yet): the look is the user's own now.
  const gone =
    stored?.startsWith('builtin:') === true &&
    !BUILTIN_LAYOUT_PRESETS.some((preset) => preset.id === stored);
  return {
    layout,
    theme,
    scenes,
    skinId,
    gameplay,
    layoutPresetId: gone ? null : stored,
    edited: gone || source.edited === true,
    thumbnail: readThumbnail(source.thumbnail),
    youtube: readYoutube(source.youtube),
  };
}

/** What a stored project keeps besides its look; the time line is checked once the play is known. */
interface KeptProject {
  readonly timeline: unknown;
  readonly inOut: InOut;
  readonly loudness: StoredLoudness | null;
  readonly media: AssetRef[];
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

/** The media list stored as `value`; null when it is none (the project cannot be used then). */
function readMedia(value: unknown): AssetRef[] | null {
  try {
    checkAssetRefs(value, 'media');
    return value as AssetRef[];
  } catch {
    return null;
  }
}

/**
 * What the project stored as `value` keeps besides its look; null when its media list is missing
 * or badly shaped. A missing or badly shaped time line is kept as it is: it fails its check once
 * the play is known, and the time line is made again then (the project keeps its own look, as for
 * any time line that does not pass).
 */
function readKept(value: unknown): KeptProject | null {
  if (typeof value !== 'object' || value === null) return null;
  const { timeline, inOut, loudness, thumbnailSource, media } = value as Record<string, unknown>;
  const list = readMedia(media);
  if (list === null) return null;
  return {
    timeline,
    media: list,
    inOut: readInOut(inOut),
    loudness: readExportLoudness(loudness),
    thumbnailSource: readThumbnailSource(thumbnailSource),
  };
}

/**
 * The look of a project nobody has edited: the default layout in the classic theme, with
 * `scenes`, and the default skin and gameplay look (a new project is given the player's choices
 * where it starts, see `startNewProject`).
 */
export function defaultLook(scenes: SceneDefaults): ProjectLook {
  return {
    layout: defaultLayout(),
    theme: null,
    scenes: copyScenes(scenes),
    ...skinOfPrefs(DEFAULT_PREFS),
    layoutPresetId: null,
    edited: false,
    thumbnail: newThumbnailDesign(),
    youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
  };
}

/**
 * What a new project starts from beyond the default look: the look of the built-in or saved layout preset the
 * user chose last, the time line rules and tracks of that layout preset (null: the settings' rules, no
 * tracks), and what is to be told when it could not be used.
 */
export interface Start {
  readonly look: ProjectLook;
  readonly rules: TimelineRules | null;
  readonly tracks: LayoutPresetTracks | null;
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
  readonly tracks: LayoutPresetTracks | null;
  /** What {@link projectOf} tells about a new project's start. */
  readonly notice: string | null;
}

/**
 * The project the main process stored (`stored`: the project as it was saved; null or undefined
 * when there is none); for one that is not stored (or no longer passes), a new one with the
 * default look (with `scenes`), which {@link withStart} gives the look of the layout preset the user
 * chose last. A stored project that does not pass is told in the new one's `notice`. Nothing
 * but the stored project is read: a layout preset that was deleted, renamed or changed since does
 * not change it. Its time line is made by {@link projectOf} once the play is known.
 */
export function openProject(scenes: SceneDefaults, stored: unknown = null): OpenedProject {
  const look = stored === null || stored === undefined ? null : readLook(stored);
  const kept = look === null ? null : readKept(stored);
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
    notice:
      stored === null || stored === undefined
        ? null
        : 'The saved project of this play could not be used, so it starts afresh',
  };
}

/** `opened`, a new project, starting from `start`. */
export function withStart(opened: OpenedProject, start: Start): OpenedProject {
  return {
    ...opened,
    look: start.look,
    rules: start.rules,
    tracks: start.tracks,
    // What the stored project's reading told stays told.
    notice: [opened.notice, start.notice].filter((text) => text !== null).join('; ') || null,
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

/** What the background clip under each card starts with: its scene style says (a pack's `scene.background`). */
export function cardBackgroundLooks(scenes: ProjectScenes): Record<SceneKind, BackgroundLook> {
  const looks = resolveSceneLooks(scenes, currentStyles()).scenes;
  const card = (kind: SceneKind): BackgroundLook => ({
    ...sceneStyleTiming(looks[kind].styleId, installedPacks())!.background,
  });
  return {
    playerCard: card('playerCard'),
    beatmapCard: card('beatmapCard'),
    results: card('results'),
  };
}

/**
 * `timeline` with the background clips under its cards set from the card styles of `scenes`
 * (what a new project in that look has); the same timeline when they are so already.
 */
export function timelineWithCardBackgrounds(
  timeline: EditTimeline,
  scenes: ProjectScenes,
): EditTimeline {
  const seeded = withCardBackgrounds(timeline, cardBackgroundLooks(scenes));
  return sameData(seeded, timeline) ? timeline : seeded;
}

/** The background clips of a new time line start as the cards' styles and the player's dimming say. */
function backgroundsOf(scenes: ProjectScenes, gameplayDim: number): BackgroundDefaults {
  return {
    gameplay: { dim: gameplayDim, blur: 0, colour: null },
    cards: cardBackgroundLooks(scenes),
  };
}

/** What laying a layout preset's tracks could not do as the layout preset has it, in words. */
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
 * layout preset it starts from (else `rules`) with that layout preset's tracks. A stored time line that does
 * not pass is made again from `rules`, without tracks (`rebuilt`): the project keeps its own look
 * and does not go back to a layout preset. `notes` tell what could not be done as the layout preset has it.
 * A new time line's background clips start with the dimming and blur of the cards' templates and,
 * under the gameplay, `gameplayDim` (0–1; the player's usual dimming when left out).
 * Throws a `PlayLoadError` when no time line can be made for the play.
 */
export function projectOf(
  opened: OpenedProject,
  rules: Readonly<TimelineRules>,
  facts: Readonly<PlayFacts>,
  gameplayDim: number = DEFAULT_BACKGROUNDS.gameplay.dim,
): { project: StudioProject; origin: TimelineOrigin; notes: string[] } {
  const { look, kept, tracks: laidTracks } = opened;
  let notes: string[] = opened.notice === null ? [] : [opened.notice];
  const fresh = (): StudioProject => {
    const laid = { unplaced: 0, dropped: 0 };
    const build = (tracks: LayoutPresetTracks | null): EditTimeline =>
      buildEditTimeline(
        {
          rules: opened.rules ?? rules,
          layout: look.layout,
          tracks,
          facts,
          backgrounds: backgroundsOf(look.scenes, gameplayDim),
        },
        laid,
      );
    try {
      let timeline: EditTimeline;
      try {
        timeline = build(laidTracks);
      } catch (error) {
        // Tracks that do not fit this play (a limit) are not the play's problem: its time line
        // is made without them.
        if (!(error instanceof RangeError) || laidTracks === null) throw error;
        timeline = build(null);
        notes = [
          ...notes,
          `The layout preset's tracks could not be laid on this play: ${error.message}`,
        ];
      }
      notes = [...notes, ...layingNotes(laid)];
      return {
        ...look,
        timeline,
        inOut: { in: null, out: null },
        loudness: null,
        // A time line made again keeps the media list the stored project had.
        media: kept?.media ?? [],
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
        // A time line fitted to the play sounds different: its measure is made again.
        loudness: same ? kept.loudness : null,
        media: kept.media,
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

/** The 32 hex digits of a replay's file hash, which follow the source in its library id. */
const REPLAY_HASH = /^[0-9a-f]{32}$/;

/**
 * The play a project is made for, in a form that is the same on every computer and in every
 * source: a replay by the hash of its file, or the difficulty Auto plays by its MD5.
 */
export const projectPlay = {
  replay: (replayId: string): ProjectPlay => {
    const hash = parseLibraryId(replayId)?.id ?? '';
    if (!REPLAY_HASH.test(hash)) throw new Error(`Not a replay id: ${JSON.stringify(replayId)}`);
    return { kind: 'replay', hash };
  },
  auto: (beatmapMd5: string): ProjectPlay => ({ kind: 'auto', md5: beatmapMd5 }),
};

/**
 * How many of the elements and scenes of the built-in preset `layoutPresetId` are not drawn in the
 * style it names (styles that come in later versions): they show in their type's default style,
 * or not at all.
 */
export function layoutPresetFallbacks(layoutPresetId: string): number {
  const builtin = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === layoutPresetId);
  if (builtin === undefined) return 0;
  const { warnings } = applyBuiltinLayoutPreset(builtin, BUILTIN_STYLES);
  return (
    warnings.elements.filter((warning) => warning.style !== null || warning.dropped).length +
    warnings.scenes.length
  );
}

/** The look the built-in preset `layoutPresetId` gives, or null when unknown. */
export function layoutPresetLook(
  layoutPresetId: string,
): Pick<StudioProject, 'layout' | 'theme' | 'scenes'> | null {
  const builtin = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === layoutPresetId);
  if (builtin === undefined) return null;
  const applied = applyBuiltinLayoutPreset(builtin, BUILTIN_STYLES);
  // The classic theme follows the export settings' accent, as the default look does.
  const classic = JSON.stringify(applied.theme) === JSON.stringify(CLASSIC_THEME);
  return {
    layout: applied.layout,
    theme: classic ? null : applied.theme,
    scenes: applied.scenes,
  };
}
