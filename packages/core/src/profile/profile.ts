/**
 * Style profiles: a channel's whole look, saved in the library and shared as `.ordprofile`
 * files (see `archive.ts`). A profile is made of parts, each optional, so that a user can
 * export or import only some of them; applying a profile leaves the parts it does not have as
 * they are.
 *
 * A profile holds the look and the defaults of a video, never anything of one computer or one
 * play: no paths (output folder, ffmpeg, osu! or library folders), no osu! API credentials or
 * caches, no replays or beatmaps (nor their ids), no segments, no interface settings, shortcuts,
 * audio offset, preview speed or master volume, and no skin files (a skin is named; it belongs
 * to its author). Fonts are never packed: only the fonts shipped with the application can be
 * chosen. Files the look uses are packed by their hash (`assets`).
 */

import type { AssetType } from '../asset-refs.ts';
import type { NormalizedAutoCursor } from '../auto/auto-cursor.ts';
import type { AudioSettings, GameplayLook, VideoSettings } from '../export/job.ts';
import type { ProfileTracks } from '../edit/profile-tracks.ts';
import type { TimelineRules } from '../edit/rules.ts';
import type { VideoLayout } from '../layout/layout.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { SceneLook } from '../scenes/scene-styles.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { ThumbnailDesign } from '../thumbnail/design.ts';
import { YOUTUBE_TEMPLATE_LIMITS } from '../thumbnail/youtube-text.ts';
import type { YoutubeTemplates } from '../thumbnail/youtube-text.ts';

/** What every profile's `format` says. */
export const PROFILE_FORMAT = 'osu-replay-director/profile';
/**
 * The version of the profile format (not of the application). Only this version is read
 * (`readProfileJson`); any other is refused.
 */
export const PROFILE_FORMAT_VERSION = 1;

/**
 * The parts a profile can have:
 * - `layout`: every element of the video, in every scene.
 * - `theme`: the component theme (widget look, accent colour, fonts).
 * - `scenes`: each scene's style and its card (template), as edited.
 * - `timeline`: the rules a new time line is laid out by: the cards' switches and lengths, the
 *   failure screen, the HUD across cuts, the music of the intro and outro, the default
 *   transition.
 * - `tracks`: the groups, the element tracks and the user's sound tracks with their clips (timed
 *   against the structure of a play, so that they fit another), and the links between them. It
 *   needs the `layout` (its clips show the layout's elements) and is read with it.
 * - `skin`: the skin by name, and how the gameplay looks with it.
 * - `cursor`: Auto's cursor.
 * - `export`: the video and audio settings (with the music and effect volumes) and the file name
 *   template.
 * - `thumb`: the thumbnail's design (with the values typed for its tokens, never whose play it
 *   shows).
 * - `youtube`: the title and description templates.
 */
export const PROFILE_PARTS = [
  'layout',
  'theme',
  'scenes',
  'timeline',
  'tracks',
  'skin',
  'cursor',
  'export',
  'thumb',
  'youtube',
] as const;
export type ProfilePart = (typeof PROFILE_PARTS)[number];

/** Who made a profile and when; shown before it is imported. */
export interface ProfileManifest {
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
  basePreset: string | null;
}

export interface ProfileParts {
  layout?: VideoLayout;
  theme?: ComponentTheme;
  scenes?: Record<SceneKind, SceneLook>;
  timeline?: TimelineRules;
  tracks?: ProfileTracks;
  skin?: {
    /** The skin's name as `skin.ini` gives it (or its folder's); the library looks it up. */
    name: string;
    gameplay: GameplayLook;
  };
  cursor?: { auto: NormalizedAutoCursor };
  export?: { video: VideoSettings; audio: AudioSettings; fileNameTemplate: string };
  thumb?: ThumbnailDesign;
  youtube?: YoutubeTemplates;
}

/** A file a profile names: by its hash, with its kind, name and size. */
export interface ProfileAsset {
  sha256: string;
  type: AssetType;
  name: string;
  bytes: number;
  /**
   * Whether the `.ordprofile` file carries the file. A file beyond the limits (`planPacking`) is
   * only named: whoever imports the profile has it missing, and points the clips that use it to a
   * file of their own.
   */
  packed: boolean;
}

export interface Profile {
  format: typeof PROFILE_FORMAT;
  version: typeof PROFILE_FORMAT_VERSION;
  manifest: ProfileManifest;
  parts: ProfileParts;
  /**
   * The files the parts name (asset options of the layout, files of the saved tracks, pictures of
   * the thumbnail), each once; those marked `packed` go alongside.
   */
  assets: ProfileAsset[];
}

/** The limits of a profile; data beyond them is refused, never cut. */
export const PROFILE_LIMITS = Object.freeze({
  name: 80,
  author: 80,
  description: 2000,
  appVersion: 32,
  /** The YouTube templates: a title of 100 characters and a description of 5,000, filled in. */
  youtubeTitle: YOUTUBE_TEMPLATE_LIMITS.title,
  youtubeDescription: YOUTUBE_TEMPLATE_LIMITS.description,
  /** `profile.json`, bytes. */
  jsonBytes: 4 * 1024 * 1024,
  /** One packed file, and all of them, bytes. */
  assetBytes: 300 * 1024 * 1024,
  totalBytes: 1024 * 1024 * 1024,
});
