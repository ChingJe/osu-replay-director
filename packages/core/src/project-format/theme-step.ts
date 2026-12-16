/**
 * The upgrade step of the component theme. Version 1 kept one theme for the whole video (the
 * project's `theme`, or none for the classic theme in the accent of the export settings), drawn
 * into every element, card and failure effect and the thumbnail; version 2 keeps a theme on each
 * of them, so every clip has its own. The clips take what the video had, so every frame is drawn
 * as it was, and the project keeps none of its own.
 */

import { copyData, isPlainObject } from '../field-checks.ts';
import { thumbnailWithSetValues } from '../thumbnail/set-values.ts';
import { CLASSIC_THEME, classicThemeWithAccent } from '../theme/theme.ts';

/**
 * The theme a version 1 project drew with: its own when it has one that is an object (the checks
 * that follow report one that is not valid), else the classic theme in `accent`, the accent of the
 * export settings as they are now.
 */
function theOldTheme(project: Readonly<Record<string, unknown>>, accent: string): unknown {
  return isPlainObject(project.theme) ? project.theme : classicThemeWithAccent(accent);
}

/** `holder` with a copy of `theme`, when it is an object; anything else as it is. */
function themed(holder: unknown, theme: unknown): unknown {
  return isPlainObject(holder) ? { ...holder, theme: copyData(theme) } : holder;
}

/** `clips` (a track's clips) with `theme` given to the kinds that have one (`kinds`). */
function themedClips(clips: unknown, theme: unknown, kinds: readonly string[]): unknown {
  if (!Array.isArray(clips)) return clips;
  return clips.map((clip: unknown) =>
    isPlainObject(clip) && typeof clip.kind === 'string' && kinds.includes(clip.kind)
      ? themed(clip, theme)
      : clip,
  );
}

/** `tracks` (video tracks) with `theme` given to the clips of the kinds `kinds`. */
function themedTracks(tracks: unknown, theme: unknown, kinds: readonly string[]): unknown {
  if (!Array.isArray(tracks)) return tracks;
  return tracks.map((track: unknown) =>
    isPlainObject(track) && 'clips' in track
      ? { ...track, clips: themedClips(track.clips, theme, kinds) }
      : track,
  );
}

/** `scenes` (the looks of new cards, by kind of card) with `theme` given to each look. */
function themedScenes(scenes: unknown, theme: unknown): unknown {
  if (!isPlainObject(scenes)) return scenes;
  return Object.fromEntries(
    Object.entries(scenes).map(([kind, looks]) => [
      kind,
      Array.isArray(looks) ? looks.map((look: unknown) => themed(look, theme)) : looks,
    ]),
  );
}

/** The kinds of clip a project's time line draws with a theme. */
const PROJECT_THEMED_KINDS = ['element', 'scene', 'fail'];

/**
 * The project `stored` (version 1) with its theme written into each clip, the looks of new cards
 * and the thumbnail, and its own `theme` gone.
 */
export function projectWithThemes(
  stored: Readonly<Record<string, unknown>>,
  accent: string,
): Record<string, unknown> {
  const theme = theOldTheme(stored, accent);
  const { theme: _theme, ...rest } = stored;
  const project: Record<string, unknown> = { ...rest };
  const { timeline } = stored;
  if (isPlainObject(timeline)) {
    project.timeline = {
      ...timeline,
      video: themedTracks(timeline.video, theme, PROJECT_THEMED_KINDS),
    };
  }
  if ('scenes' in stored) project.scenes = themedScenes(stored.scenes, theme);
  if ('thumbnail' in stored) project.thumbnail = themed(stored.thumbnail, theme);
  return project;
}

/**
 * The parts of a version 1 layout preset with its `theme` part written into the saved element
 * clips, the looks of the cards and the thumbnail it has; a preset without a theme part gets the
 * classic theme (which follows the accent of the settings when the preset is applied). The theme
 * part stays, as a theme to paste into what the preset has no part for, only when one of the
 * three parts is missing (see `LayoutPresetParts.theme`).
 */
export function partsWithThemes(parts: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const theme: unknown = isPlainObject(parts.theme) ? parts.theme : CLASSIC_THEME;
  const { theme: own, ...rest } = parts;
  const next: Record<string, unknown> = { ...rest };
  if (isPlainObject(parts.tracks)) {
    next.tracks = {
      ...parts.tracks,
      video: themedTracks(parts.tracks.video, theme, ['element']),
    };
  }
  if ('scenes' in parts) next.scenes = themedScenes(parts.scenes, theme);
  if (isPlainObject(parts.thumb)) next.thumb = themed(parts.thumb, theme);
  const complete = isPlainObject(parts.tracks) && 'scenes' in parts && isPlainObject(parts.thumb);
  if (own !== undefined && !complete) next.theme = own;
  return next;
}

/**
 * `project` (a version 1 project that has its themes in the clips, see `projectWithThemes`) with
 * its thumbnail's theme written with the values the thumbnail's style drew with, so that the
 * thumbnails of the `LEGACY_THUMBNAIL_LOOKS`, which read their text, plate colours and fonts from the theme, look as
 * they did (`thumbnail/set-values.ts`).
 */
export function projectWithThumbnailValues(
  project: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return 'thumbnail' in project
    ? { ...project, thumbnail: thumbnailWithSetValues(project.thumbnail) }
    : { ...project };
}

/** `parts` (themes written in, see `partsWithThemes`) with the thumbnail's theme written the same way. */
export function partsWithThumbnailValues(
  parts: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return isPlainObject(parts.thumb)
    ? { ...parts, thumb: thumbnailWithSetValues(parts.thumb) }
    : { ...parts };
}
