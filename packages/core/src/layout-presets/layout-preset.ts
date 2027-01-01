/**
 * Layout presets: a channel's whole look, saved in the library and shared as `.ordlayout`
 * files (see `archive.ts`). A layout preset is made of parts, each optional, so that a user can
 * export or import only some of them; applying a layout preset leaves the parts it does not have as
 * they are.
 *
 * A layout preset holds the look and the defaults of a video, never anything of one computer or one
 * play: no paths (output folder, ffmpeg, osu! or library folders), no osu! API credentials or
 * caches, no replays or beatmaps (nor their ids), no segments, no interface settings, shortcuts,
 * audio offset, preview speed or master volume, and no skin files (a skin is named; it belongs
 * to its author). Fonts are never packed: only the fonts shipped with the application can be
 * chosen. Files the look uses are packed by their hash (`assets`).
 */

import type { AssetType } from '../asset-refs.ts';
import type { NormalizedAutoCursor } from '../auto/auto-cursor.ts';
import type { GameplayLook, VideoSettings } from '../export/job.ts';
import type { LayoutPresetTracks } from '../edit/preset-tracks.ts';
import type { TimelineRules } from '../edit/rules.ts';
import type { VideoKind } from '../edit/video-kind.ts';
import type { SceneLooks } from '../style-packs/scene-styles.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { ThumbnailDesign } from '../thumbnail/design.ts';
import { YOUTUBE_TEMPLATE_LIMITS } from '../thumbnail/youtube-text.ts';
import type { YoutubeTemplates } from '../thumbnail/youtube-text.ts';

/** What every layout preset's `format` says. */
export const LAYOUT_PRESET_FORMAT = 'osu-replay-director/layout-preset';
/**
 * The version of the format (not of the application) that a layout preset of one play is written as.
 * Version 1, which 0.1.0 to 0.2.2 wrote, is upgraded when it is read (`readLayoutPresetJson`: the
 * content is the same, every clip keeps its own options).
 */
export const LAYOUT_PRESET_FORMAT_VERSION = 2;
/**
 * The latest version read. One of two plays is written as it, so that an application that knows
 * nothing of a second play refuses it.
 */
export const LATEST_LAYOUT_PRESET_VERSION = 3;

/**
 * The parts a layout preset can have:
 * - `scenes`: for each kind of card, the style, option values and component theme of each card of
 *   the kind on the time line, in the order of the cards (at least one).
 * - `timeline`: the rules a new time line is laid out by: the cards' switches and lengths, the
 *   failure effect and the music of the intro and outro.
 * - `tracks`: the groups, the element tracks and the user's sound tracks with their clips (each
 *   element clip with its own look and theme; timed against the structure of a play, so that they fit
 *   another), the playfield's place and the links between them.
 * - `skin`: the skin by name, and how the gameplay looks with it.
 * - `cursor`: Auto's cursor.
 * - `export`: the video settings and the file name template.
 * - `thumb`: the thumbnail's design: its style, options, theme and layers with their text templates.
 *   The values typed for its tokens belong to one play and are not kept.
 * - `youtube`: the title and description templates.
 */
export const LAYOUT_PRESET_PARTS = [
  'scenes',
  'timeline',
  'tracks',
  'skin',
  'cursor',
  'export',
  'thumb',
  'youtube',
] as const;
export type LayoutPresetPart = (typeof LAYOUT_PRESET_PARTS)[number];

/** Who made a layout preset and when; shown before it is imported. */
export interface LayoutPresetManifest {
  /** 1–80 characters. */
  name: string;
  /** 0–80 characters. */
  author: string;
  /** When it was made, as an ISO 8601 UTC time (`2026-10-29T12:00:00.000Z`). */
  createdAt: string;
  /** The version of the application that made it; only shown. */
  appVersion: string;
  /** At most 2,000 characters; null for none. */
  description: string | null;
  /** The preset it started from (`builtin:showcase`), null for none; only shown. */
  baseLayoutPreset: string | null;
}

export interface SkinPart {
  /** The skin's name as `skin.ini` gives it (or its folder's); the library looks it up. */
  name: string;
  gameplay: GameplayLook;
}

export interface LayoutPresetParts {
  /**
   * Only in a layout preset that version 1 (0.1.0 to 0.2.2) wrote with a theme but without all of
   * the parts that carry one now (tracks, scenes and thumb): the theme the missing parts would
   * have had. Applying such a layout preset pastes it into the project's clips of those parts
   * once, but only when the parts applied include one of the three, or when the file holds
   * nothing else; a file applied for its other parts leaves the project's themes as they are. It
   * is never written by this version and is not one of the parts a user chooses.
   */
  theme?: ComponentTheme;
  scenes?: SceneLooks;
  timeline?: TimelineRules;
  tracks?: LayoutPresetTracks;
  skin?: SkinPart & {
    /** Only in a layout preset of two plays: the second's. */
    others?: [SkinPart & { play: 2 }];
  };
  cursor?: { auto: NormalizedAutoCursor };
  export?: { video: VideoSettings; fileNameTemplate: string };
  thumb?: ThumbnailDesign;
  youtube?: YoutubeTemplates;
}

/** A file a layout preset names: by its hash, with its kind, name and size. */
export interface LayoutPresetAsset {
  sha256: string;
  type: AssetType;
  name: string;
  bytes: number;
  /**
   * Whether the `.ordlayout` file carries the file. A file beyond the limits (`planPacking`) is
   * only named: whoever imports the layout preset has it missing, and points the clips that use it to a
   * file of their own.
   */
  packed: boolean;
}

/**
 * A style pack a layout preset's saved clips or scenes use: which pack (`id`, the `version` the
 * author gave it) and which file (`sha256` of its `.ordstyle`, carried in the `.ordlayout` file
 * as `styles/<sha256>.ordstyle`). Importing installs the packs the user does not have; when the
 * user has another version of the same id, the user chooses which one the layout preset uses.
 */
export interface LayoutPresetStylePack {
  id: string;
  version: string;
  sha256: string;
}

type LayoutPresetVersion =
  typeof LAYOUT_PRESET_FORMAT_VERSION | typeof LATEST_LAYOUT_PRESET_VERSION;

export interface LayoutPreset {
  format: typeof LAYOUT_PRESET_FORMAT;
  version: LayoutPresetVersion;
  /** Absent: horizontal. */
  shape?: 'vertical';
  /** Of a video of two plays side by side. Absent: of one. */
  plays?: 2;
  manifest: LayoutPresetManifest;
  parts: LayoutPresetParts;
  /**
   * The files the parts name (asset options of the saved element clips, files of the saved tracks, pictures of
   * the thumbnail), each once; those marked `packed` go alongside.
   */
  assets: LayoutPresetAsset[];
  /**
   * The style packs the parts use, each once: each of these is used by a style of the saved
   * element clips or of the scenes. A style outside the application's own `builtin` namespace whose
   * pack is not listed was not installed where the layout preset was made.
   */
  stylePacks: LayoutPresetStylePack[];
}

/** What the `shape` of a stored layout must be. */
export const STORED_SHAPE =
  '"vertical", or left out for a horizontal video; any other shape needs a newer osu-replay-director';

export function shapeOfLayoutPreset(layoutPreset: Pick<LayoutPreset, 'shape'>): FrameShape {
  return layoutPreset.shape ?? 'horizontal';
}

export function kindOfLayoutPreset({
  shape,
  plays,
}: Readonly<Pick<LayoutPreset, 'shape' | 'plays'>>): VideoKind {
  return { shape: shape ?? 'horizontal', plays: plays ?? 1 };
}

/** The fields that say what videos a layout preset is for, and the version that goes with them. */
export function kindFields({
  shape,
  plays,
}: VideoKind): Pick<LayoutPreset, 'version' | 'shape' | 'plays'> {
  return {
    version: plays === 1 ? LAYOUT_PRESET_FORMAT_VERSION : LATEST_LAYOUT_PRESET_VERSION,
    ...(shape === 'vertical' ? { shape } : {}),
    ...(plays === 1 ? {} : { plays }),
  };
}

export function layoutPresetOfKind(
  layoutPreset: Readonly<LayoutPreset>,
  kind: VideoKind,
): LayoutPreset {
  const { shape: _shape, plays: _plays, ...rest } = layoutPreset;
  return { ...rest, ...kindFields(kind) };
}

export function layoutPresetOfShape(
  layoutPreset: Readonly<LayoutPreset>,
  shape: FrameShape,
): LayoutPreset {
  return layoutPresetOfKind(layoutPreset, { ...kindOfLayoutPreset(layoutPreset), shape });
}

/** The limits of a layout preset; data beyond them is refused, never cut. */
export const LAYOUT_PRESET_LIMITS = Object.freeze({
  name: 80,
  author: 80,
  description: 2000,
  appVersion: 32,
  /** The YouTube templates: a title of 100 characters and a description of 5,000, filled in. */
  youtubeTitle: YOUTUBE_TEMPLATE_LIMITS.title,
  youtubeDescription: YOUTUBE_TEMPLATE_LIMITS.description,
  /**
   * `layout-preset.json`, bytes. Written with indentation, a layout preset that holds as many
   * clips as a time line may have (each with its own theme and the largest set of options) and as
   * many keyframes is about 13 MB.
   */
  jsonBytes: 24 * 1024 * 1024,
  /** One style pack file, bytes (a pack's own limit; see the style pack format). */
  stylePackBytes: 20 * 1024 * 1024,
  /** Most style packs one layout preset carries. */
  stylePacks: 64,
  /** One packed file, and all of them, bytes. */
  assetBytes: 300 * 1024 * 1024,
  totalBytes: 1024 * 1024 * 1024,
});
