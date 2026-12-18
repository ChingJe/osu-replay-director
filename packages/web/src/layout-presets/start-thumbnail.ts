/**
 * The thumbnail a new project starts with: the one of the layout preset it starts from, else the
 * default design, with the skins of its mod icons and the accent of the settings. Pure.
 */

import {
  legacyThemePaste,
  newThumbnailDesign,
  thumbnailWithSetValues,
  withFollowedAccent,
} from '@ord/core';
import type {
  ComponentTheme,
  LayoutPresetParts,
  SkinInfo,
  StoredLayoutPreset,
  ThumbnailDesign,
} from '@ord/core';
import type { SelectedLayoutPreset } from '../prefs/prefs-store.ts';
import { layoutPresetLook } from '../project/project.ts';
import { layoutPresetIdOf, layoutPresetKey } from './layout-preset-library.ts';
import { lookFromParts, withModIconSkins } from './layout-preset-look.ts';

/** What a holder of a theme takes of a layout preset of version 1 (see `legacyThemePaste`). */
export function themedBy(
  parts: Readonly<LayoutPresetParts>,
): <T extends { theme: ComponentTheme }>(holder: T) => T {
  const theme = legacyThemePaste(parts)?.theme;
  return (holder) => (theme === undefined ? holder : { ...holder, theme: structuredClone(theme) });
}

/** The thumbnail a layout preset's parts give a new project: its own, else the default one themed. */
export function thumbnailOfParts(parts: Readonly<LayoutPresetParts>): ThumbnailDesign {
  return (
    lookFromParts(parts).thumbnail ?? thumbnailWithSetValues(themedBy(parts)(newThumbnailDesign()))
  );
}

/**
 * The thumbnail a new project starts with, as `startNewProject` gives it, when `selected` is the
 * layout preset chosen for new projects (null: none) and `presets` are the user's (null: not read
 * yet, so a layout preset of the user's gives the default design). The mod icons take the skins of
 * `skins` (null: not read, the skin names are dropped) and the classic theme the accent `accent`.
 *
 * It tells a built-in preset from one of the user's as the start of a new project does (`startOf`
 * in project-start.ts), but reads the user's from `presets` and not from the library: one that is
 * listed but cannot be read gives its thumbnail here, while the project then starts from Default.
 */
export function startThumbnailOf(
  selected: SelectedLayoutPreset | null,
  presets: readonly StoredLayoutPreset[] | null,
  skins: readonly SkinInfo[] | null,
  accent: string,
): ThumbnailDesign {
  let thumbnail = newThumbnailDesign();
  if (selected !== null && layoutPresetIdOf(selected.id) === null) {
    thumbnail = layoutPresetLook(selected.id)?.thumbnail ?? thumbnail;
  } else if (selected !== null) {
    const chosen = presets?.find((stored) => layoutPresetKey(stored.id) === selected.id);
    if (chosen !== undefined) thumbnail = thumbnailOfParts(chosen.layoutPreset.parts);
  }
  const iconed = withModIconSkins({ thumbnail }, skins).thumbnail!;
  return withFollowedAccent({ thumb: iconed }, accent).thumb!;
}
