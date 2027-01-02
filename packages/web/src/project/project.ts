/**
 * The project the studio edits for one replay (or one difficulty played by Auto): the video's
 * layout, the look of its scenes, its time line and which layout preset it started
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
  builtinLayoutPresetById,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  DEFAULT_YOUTUBE_TEMPLATES,
  applyBuiltinLayoutPreset,
  checkAssetRefs,
  checkYoutubeTemplates,
  keptThumbnailDesign,
  parseLibraryId,
  readExportLoudness,
  readMadeChanges,
  withoutFailureStyle,
  readKeptWebsite,
  savedElementClips,
  checkStoredScenes,
  resolveSceneChoice,
  registeredStyle,
  newCardBehind,
  sceneStyleTiming,
  newThumbnailDesign,
  songOffsetOf,
} from '@ord/core';
import type {
  AssetRef,
  ExportLoudness,
  FrameShape,
  KeptWebsite,
  LayoutPresetParts,
  LookId,
  MadeChanges,
  ProjectPlay,
  ReplayPlay,
  SceneChoice,
  SceneKind,
  ThumbnailDesign,
  YoutubeTemplates,
} from '@ord/core';
import { firstLooksOf, storedPlayfieldSeed, DEFAULT_PLAYFIELD_SEED } from '@ord/core/edit';
import type {
  BackgroundLook,
  CardBehind,
  EditTimeline,
  PlayNumber,
  LayoutPresetTracks,
  PlayfieldLook,
  PlayfieldSeed,
  TimelineRules,
} from '@ord/core/edit';
import { playfieldSeed } from '../prefs/gameplay-look.ts';
import { DEFAULT_PREFS, parseAutoSettings } from '../prefs/prefs.ts';
import type { AutoSettings } from '../prefs/prefs.ts';
import type { ProjectScenes } from '../playback/video-look.ts';
import { joinNotices } from '../text-format.ts';
import { currentStyles, installedPacks } from '../render/pack/installed-packs.ts';

/** The video times of the project's In and Out marks (null: not set). */
export interface InOut {
  in: number | null;
  out: number | null;
}

/** The loudness measured for a mix, as the project file keeps it (and an export job carries it). */
export type StoredLoudness = ExportLoudness;

export interface StudioProject {
  /**
   * The look new cards take when the time line has no card of their kind (a card put in from the
   * media list takes the look of the first one there is). Not drawn anywhere; set by a new project
   * and by applying or saving a layout preset.
   */
  scenes: ProjectScenes;
  /**
   * "Skip intro automatically": the play starts where skipping the intro lands, when the beatmap
   * has an intro to skip. It is part of which stretch of the replay the video is cut from, so
   * the project keeps it (the skin and the gameplay look are on the playfield clips).
   */
  skipIntro: boolean;
  /**
   * How Auto plays, for the project of an Auto play; null for a replay's. It is part of the play
   * itself (like the replay's file), so the project keeps it, not a clip. A new project takes it
   * from the settings once; the settings do not change it afterwards.
   */
  auto: AutoSettings | null;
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
  /** How the project differed from that layout preset when it was made; absent or null: in nothing. */
  madeChanges?: MadeChanges | null;
  /** The video's thumbnail. */
  thumbnail: ThumbnailDesign;
  /** The YouTube title and description, filled in with the thumbnail's data. */
  youtube: YoutubeTemplates;
  /** The website's data the preview and every export use; absent: they follow the website. */
  website?: KeptWebsite | undefined;
  /**
   * The online offset of the beatmap's song (`BeatmapSetManifest.songOffsetMs`) as it was when one
   * was first found, so that the video sounds the same on a computer that has none; absent: none
   * was found yet. Not a step of the undo history.
   */
  songOffsetMs?: number | undefined;
}

/**
 * The look a project carries from one replay to the next (not its time line, which is the
 * play's, nor its thumbnail's source).
 */
export type ProjectLook = Pick<
  StudioProject,
  'scenes' | 'skipIntro' | 'layoutPresetId' | 'thumbnail' | 'youtube'
>;

/** What a new project takes its scenes from. */
export type SceneDefaults = Readonly<ProjectScenes>;

/** A copy of `scenes` that shares nothing with it. */
function copyScenes(scenes: Readonly<ProjectScenes>): ProjectScenes {
  return structuredClone(scenes) as ProjectScenes;
}

/**
 * The look of new cards stored as `value`: a style of each scene and its options as stored, not
 * resolved (a style this version does not have is drawn in the scene's default, and comes back
 * once its pack is installed again); null when it is not that.
 */
function readScenes(value: unknown): ProjectScenes | null {
  try {
    checkStoredScenes(value, 'scenes');
    return copyScenes(value as ProjectScenes);
  } catch {
    return null;
  }
}

/**
 * The thumbnail stored as `value`; one that does not pass keeps what does (its other layers
 * and values).
 */
function readThumbnail(value: unknown): ThumbnailDesign {
  // A thumbnail whose theme cannot be read has the classic theme.
  const kept = keptThumbnailDesign(value, CLASSIC_THEME);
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

/** The look stored as `value`, or null when it does not pass (a field missing included). */
function readLook(value: unknown): ProjectLook | null {
  if (typeof value !== 'object' || value === null) return null;
  const source = value as Record<string, unknown>;
  const scenes = readScenes(source.scenes);
  if (
    scenes === null ||
    typeof source.skipIntro !== 'boolean' ||
    source.thumbnail === undefined ||
    source.youtube === undefined
  ) {
    return null;
  }
  const stored = typeof source.layoutPresetId === 'string' ? source.layoutPresetId : null;
  // A built-in layout preset this version no longer has (or not yet): the look is the user's own now.
  const gone =
    stored?.startsWith('builtin:') === true && builtinLayoutPresetById(stored) === undefined;
  return {
    scenes,
    skipIntro: source.skipIntro,
    layoutPresetId: gone ? null : stored,
    thumbnail: readThumbnail(source.thumbnail),
    youtube: readYoutube(source.youtube),
  };
}

/** The Auto play stored as `value`; null when there is none (a replay's project) or it is not one. */
function readAuto(value: unknown): AutoSettings | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? parseAutoSettings(value)
    : null;
}

/** What a stored project keeps besides its look; the time line is checked once the play is known. */
interface KeptProject {
  readonly timeline: unknown;
  readonly inOut: InOut;
  readonly loudness: StoredLoudness | null;
  readonly media: AssetRef[];
  readonly madeChanges: MadeChanges | null;
  readonly website?: KeptWebsite | undefined;
  readonly songOffsetMs?: number | undefined;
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

const WEBSITE_LOST =
  'The website data kept in this project could not be read. The project follows the website again.';

/** What `website` has for a time line of the first play alone. */
export function withoutOthers(website: KeptWebsite): KeptWebsite {
  const { others: _others, ...rest } = website;
  return rest;
}

/** The stored project's website data, and what is to be told when it cannot be read. */
function readWebsite(value: unknown): { website?: KeptWebsite; notice: string | null } {
  const { website } = value as Record<string, unknown>;
  if (website === undefined) return { notice: null };
  const kept = readKeptWebsite(website);
  return kept === null ? { notice: WEBSITE_LOST } : { website: kept, notice: null };
}

/**
 * What the project stored as `value` keeps besides its look; null when its media list is missing
 * or badly shaped. A missing or badly shaped time line is kept as it is: it fails its check once
 * the play is known, and the time line is made again then (the project keeps its own look, as for
 * any time line that does not pass).
 */
function readKept(value: unknown): KeptProject | null {
  if (typeof value !== 'object' || value === null) return null;
  const read = withoutFailureStyle(value) as Record<string, unknown>;
  const { timeline, inOut, loudness, media, madeChanges, songOffsetMs } = read;
  const list = readMedia(media);
  if (list === null) return null;
  return {
    timeline,
    media: list,
    inOut: readInOut(inOut),
    loudness: readExportLoudness(loudness),
    madeChanges: readMadeChanges(madeChanges),
    songOffsetMs: songOffsetOf(songOffsetMs) || undefined,
  };
}

/**
 * The look of a project nobody has edited: the classic theme in every card of `scenes` and in the
 * thumbnail (`startNewProject` gives them the accent of the settings), and the default intro skip
 * (a new project is given the player's choices where it starts, see `startNewProject`).
 */
export function defaultLook(scenes: SceneDefaults): ProjectLook {
  return {
    scenes: copyScenes(scenes),
    skipIntro: DEFAULT_PREFS.playback.skipIntro,
    layoutPresetId: null,
    thumbnail: newThumbnailDesign(),
    youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
  };
}

/**
 * What a new project starts from beyond the default look: the look of the layout preset new projects
 * start from, the time line rules and tracks of that layout preset (null: the settings' rules, no
 * tracks), and what is to be told when it could not be used.
 */
export interface Start {
  readonly look: ProjectLook;
  readonly rules: TimelineRules | null;
  readonly tracks: LayoutPresetTracks | null;
  readonly notice: string | null;
  /** The skin part of the layout preset, when it has one: a new project's clips start with it. */
  readonly skin?: LayoutPresetParts['skin'];
  /** The cursor part of the layout preset, when it has one: a new Auto project starts with it. */
  readonly cursor?: LayoutPresetParts['cursor'];
}

/** The second play of a new project, and how the two are laid out. */
export interface Beside {
  readonly replay: ReplayPlay;
  /** What the first play and this one are called in the time line (`playerNames`). */
  readonly players: readonly [string, string];
  readonly look: LookId;
  /** The play on the left side. */
  readonly left: PlayNumber;
  /**
   * The tracks of the user's layout preset of two plays it starts from, in place of the elements of
   * `look`; the rest of the project's look is the layout preset's too.
   */
  readonly tracks?: LayoutPresetTracks;
}

/** A project's look and what it keeps besides, read before the play is loaded. */
export interface OpenedProject {
  /** The stored project's look; for a new project the default one until {@link withStart}. */
  readonly look: ProjectLook;
  /** The stored project's time line and marks; null for a project that is new. */
  readonly kept: KeptProject | null;
  /** Of a new project, laid out by these rules (null: the settings') with these tracks. */
  readonly rules: TimelineRules | null;
  readonly tracks: LayoutPresetTracks | null;
  /**
   * What the playfield and game sound clips of a time line made now start with: the settings' skin
   * and gameplay look for a new project (`startNewProject`), the look the stored time line's first
   * playfield and game sound clip had for a stored project whose time line cannot be used and is
   * made again (the default look when it has none).
   */
  readonly seed: PlayfieldSeed;
  /**
   * How Auto plays, as the stored project has it; for a new project (see `startNewProject`) the
   * settings' and the layout preset's cursor. Null when the project stored none (a replay's, or
   * one written before Auto was kept): the host then gives an Auto play the settings'.
   */
  readonly auto: AutoSettings | null;
  /** What `projectOf` tells about a new project's start. */
  readonly notice: string | null;
  /** The skin part of the layout preset the project starts from, when it has one (see `startNewProject`). */
  readonly skin?: LayoutPresetParts['skin'];
  /** The cursor part of the layout preset the project starts from, when it has one. */
  readonly cursor?: LayoutPresetParts['cursor'];
  /** What the second play's playfield clips start with, where the layout preset's skin part says. */
  readonly secondSeed?: PlayfieldSeed;
  readonly beside?: Beside;
  /** Of a new project, that of the project of the same beatmap it is made from; absent: none. */
  readonly songOffsetMs?: number | undefined;
}

/**
 * The project the main process stored (`stored`: the project as it was saved; null or undefined
 * when there is none); for one that is not stored (or no longer passes), a new one with the
 * default look (with `scenes`), which {@link withStart} gives the look of the layout preset new
 * projects start from. A stored project that does not pass is told in the new one's `notice`. Nothing
 * but the stored project is read: a layout preset that was deleted, renamed or changed since does
 * not change it. Its time line is made by `projectOf` once the play is known.
 */
export function openProject(scenes: SceneDefaults, stored: unknown = null): OpenedProject {
  const look = stored === null || stored === undefined ? null : readLook(stored);
  const kept = look === null ? null : readKept(stored);
  if (look !== null && kept !== null) {
    const { website, notice } = readWebsite(stored);
    return {
      look,
      kept: website === undefined ? kept : { ...kept, website },
      rules: null,
      tracks: null,
      // A time line that fails its check is made again from the look it had.
      seed: storedPlayfieldSeed(kept.timeline, DEFAULT_PLAYFIELD_SEED),
      auto: readAuto((stored as Record<string, unknown>).auto),
      notice,
    };
  }
  return {
    look: defaultLook(scenes),
    kept: null,
    rules: null,
    tracks: null,
    // A project that starts afresh (none stored, or the file cannot be used) is a new one: the settings.
    seed: playfieldSeed(DEFAULT_PREFS),
    auto: null,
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
    ...(start.skin === undefined ? {} : { skin: start.skin }),
    ...(start.cursor === undefined ? {} : { cursor: start.cursor }),
    // What the stored project's reading told stays told.
    notice: joinNotices([opened.notice, start.notice]),
  };
}

/**
 * The look a play is loaded with for `opened`: that of the stored time line's first playfield clip
 * (the seed holds it), the settings' for a new project.
 */
export function loadLookOf(opened: Pick<OpenedProject, 'seed'>): PlayfieldLook {
  return opened.seed.look;
}

/** `marks` kept within a video of `end` ms: one past the end is the end, both past it are gone. */
function inOutWithin(marks: InOut, end: number): InOut {
  const start = marks.in !== null && marks.in < end ? marks.in : null;
  const stop = marks.out === null ? null : Math.min(marks.out, end);
  return start !== null && stop !== null && start >= stop
    ? { in: null, out: null }
    : { in: start, out: stop };
}

/**
 * `marks` taken through `map` (a fit of the time line they were set on) and kept within a video
 * of `end` ms: the marks of a time line whose rate changed, kept on their beatmap time.
 */
export function marksThrough(marks: InOut, map: (t: number) => number, end: number): InOut {
  return inOutWithin(movedMarks(marks, map), end);
}

/** `marks` at the video times `map` takes them to. */
function movedMarks(marks: InOut, map: (t: number) => number): InOut {
  return {
    in: marks.in === null ? null : map(marks.in),
    out: marks.out === null ? null : map(marks.out),
  };
}

/**
 * What the background clip under a card of `kind` in the look `choice` starts with: its scene
 * style says (a pack's `scene.background`); a style this version does not have is the scene's
 * default.
 */
export function cardBackgroundOf(
  kind: SceneKind,
  choice: Readonly<SceneChoice>,
  shape: FrameShape,
): BackgroundLook {
  const { choice: resolved } = resolveSceneChoice(kind, choice, currentStyles(), shape);
  return { ...sceneStyleTiming(resolved.styleId, installedPacks())!.background };
}

/** What a new card of `kind` in the look `choice` does to the play in a video of `shape` (see `newCardBehind`). */
export function cardBehindOf(
  kind: SceneKind,
  choice: Readonly<SceneChoice>,
  shape: FrameShape,
): CardBehind {
  const { styleId } = resolveSceneChoice(kind, choice, currentStyles(), shape).choice;
  return newCardBehind({ scene: kind, styleId }, shape, installedPacks())!;
}

/**
 * What the background clip under each kind of card starts with, in the first look `scenes` has for
 * it (a new time line has one card of each kind).
 */
export function cardBackgroundLooks(
  scenes: ProjectScenes,
  shape: FrameShape,
): Record<SceneKind, BackgroundLook> {
  const firsts = firstLooksOf(scenes);
  return {
    playerCard: cardBackgroundOf('playerCard', firsts.playerCard, shape),
    beatmapCard: cardBackgroundOf('beatmapCard', firsts.beatmapCard, shape),
    results: cardBackgroundOf('results', firsts.results, shape),
  };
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
  const builtin = builtinLayoutPresetById(layoutPresetId);
  if (builtin === undefined) return 0;
  const { warnings, tracks } = applyBuiltinLayoutPreset(builtin, BUILTIN_STYLES);
  const clips = savedElementClips(tracks).filter(
    (clip) => registeredStyle(currentStyles(), clip.type, clip.styleId) === null,
  );
  return clips.length + warnings.scenes.length;
}

/** The look the built-in preset `layoutPresetId` gives, or null when unknown. */
export function layoutPresetLook(layoutPresetId: string):
  | (Pick<StudioProject, 'scenes'> & {
      tracks: LayoutPresetTracks;
      /** The preset's own thumbnail design; null when it has none (the default one stays). */
      thumbnail: StudioProject['thumbnail'] | null;
    })
  | null {
  const builtin = builtinLayoutPresetById(layoutPresetId);
  if (builtin === undefined) return null;
  const applied = applyBuiltinLayoutPreset(builtin, BUILTIN_STYLES);
  return {
    tracks: applied.tracks,
    scenes: applied.scenes,
    thumbnail: applied.thumb,
  };
}
