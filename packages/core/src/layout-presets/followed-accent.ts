/**
 * The classic theme follows the accent of the export settings. A layout preset made without
 * choosing a colour (the built-in classic ones, and any that was saved from a video in the classic
 * theme at its default accent) keeps the classic theme as it is, and a video made from it has the
 * classic theme in the settings' accent. This is that rule, for the themes inside a layout
 * preset's parts: the saved element clips, the looks of the cards and the thumbnail.
 */

import { classicThemeForThumbnail } from '../thumbnail/set-values.ts';
import { classicThemeWithAccent, CLASSIC_THEME } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { LayoutPresetParts } from './layout-preset.ts';
import { sameData } from '../same-data.ts';

/**
 * Whether `theme` is the classic theme as a video shows it with the settings' `accent`: the
 * default classic theme or the classic theme in that accent. Such a theme follows the settings'
 * accent.
 */
function followsAccent(theme: Readonly<ComponentTheme>, accent: string): boolean {
  return sameData(theme, CLASSIC_THEME) || sameData(theme, classicThemeWithAccent(accent));
}

/** `theme` in the settings' `accent` when it follows it, else `theme` itself. */
function followed<T extends { theme: ComponentTheme }>(holder: T, accent: string): T {
  return followsAccent(holder.theme, accent)
    ? { ...holder, theme: classicThemeWithAccent(accent) }
    : holder;
}

/**
 * `thumb` with its theme in the settings' `accent` when it follows it. The classic theme of a
 * thumbnail in one of the `LEGACY_THUMBNAIL_LOOKS` has what the style draws with written into it
 * (`classicThemeForThumbnail`): that theme follows the accent as well, kept in that form.
 */
function followedThumbnail<T extends { styleId: string; theme: ComponentTheme }>(
  thumb: T,
  accent: string,
): T {
  const plain = followed(thumb, accent);
  if (plain !== thumb) return plain;
  const written = [CLASSIC_THEME.accent, accent].some((one) =>
    sameData(thumb.theme, classicThemeForThumbnail(one, thumb.styleId)),
  );
  return written ? { ...thumb, theme: classicThemeForThumbnail(accent, thumb.styleId) } : thumb;
}

/**
 * `parts` with each theme that follows the settings' `accent` (see `followsAccent`) written in it;
 * everything else is the very same value. Applying a layout preset, starting a video from one and
 * comparing a video with one go through this, so that all three read the classic theme alike.
 */
export function withFollowedAccent(
  parts: Readonly<LayoutPresetParts>,
  accent: string,
): LayoutPresetParts {
  const next: LayoutPresetParts = { ...parts };
  if (parts.theme !== undefined && followsAccent(parts.theme, accent)) {
    next.theme = classicThemeWithAccent(accent);
  }
  if (parts.tracks !== undefined) {
    next.tracks = {
      ...parts.tracks,
      video: parts.tracks.video.map((track) =>
        'clips' in track
          ? { ...track, clips: track.clips.map((clip) => followed(clip, accent)) }
          : track,
      ),
    };
  }
  if (parts.scenes !== undefined) {
    next.scenes = Object.fromEntries(
      Object.entries(parts.scenes).map(([kind, looks]) => [
        kind,
        looks.map((look) => followed(look, accent)),
      ]),
    ) as NonNullable<LayoutPresetParts['scenes']>;
  }
  if (parts.thumb !== undefined) next.thumb = followedThumbnail(parts.thumb, accent);
  return next;
}
