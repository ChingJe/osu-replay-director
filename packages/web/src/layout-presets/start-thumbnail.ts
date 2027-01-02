/**
 * The thumbnail a new project starts with: the one of the layout preset it starts from, else the
 * default design, with the skins of its mod icons and the accent of the settings. Pure.
 */

import {
  builtinLayoutPresetById,
  legacyThemePaste,
  newThumbnailDesign,
  kindOfLayoutPreset,
  thumbnailWithSetValues,
  withFollowedAccent,
} from '@ord/core';
import type {
  ComponentTheme,
  LayoutPreset,
  LayoutPresetParts,
  SkinInfo,
  StoredLayoutPreset,
  ThumbnailDesign,
} from '@ord/core';
import { sameKind } from '@ord/core/edit';
import type { VideoKind } from '@ord/core/edit';
import type { SelectedLayoutPreset } from '../prefs/prefs-store.ts';
import { layoutPresetLook } from '../project/project.ts';
import { layoutPresetIdOf, layoutPresetKey } from './layout-preset-library.ts';
import { lookFromParts, withModIconSkins } from './layout-preset-look.ts';
import { NEW_VIDEO_SHAPE } from './start-choice.ts';

const NEW_PROJECT: VideoKind = { shape: NEW_VIDEO_SHAPE, plays: 1 };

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
 * The one of the user's layout presets `presets` that `selected` names; null when there is none or
 * it is for other videos than horizontal ones of one play, from which no new project starts (see `startOf` in project-start.ts).
 */
export function startPresetIn(
  presets: readonly StoredLayoutPreset[],
  selected: SelectedLayoutPreset,
): LayoutPreset | null {
  const found = presets.find((stored) => layoutPresetKey(stored.id) === selected.id)?.layoutPreset;
  return found === undefined || !sameKind(kindOfLayoutPreset(found), NEW_PROJECT) ? null : found;
}

/**
 * The thumbnail a new project starts with, as `startNewProject` gives it, when `selected` is the
 * layout preset chosen for new projects (null: none) and `presets` are the user's (null: not read
 * yet, so a layout preset of the user's gives the default design). The mod icons take the skins of
 * `skins` (null: not read, the skin names are dropped) and the classic theme the accent `accent`.
 *
 * A layout preset of the user's is the one of `presets`: `StartSeedSource` gives there the one
 * `startOf` in project-start.ts reads from the library, so that a preset that is listed but cannot
 * be read gives the default design here as the project then starts from Default.
 */
export function startThumbnailOf(
  selected: SelectedLayoutPreset | null,
  presets: readonly StoredLayoutPreset[] | null,
  skins: readonly SkinInfo[] | null,
  accent: string,
): ThumbnailDesign {
  let thumbnail = newThumbnailDesign();
  if (selected !== null && layoutPresetIdOf(selected.id) === null) {
    const builtin = builtinLayoutPresetById(selected.id);
    if (builtin !== undefined && sameKind(kindOfLayoutPreset(builtin), NEW_PROJECT)) {
      thumbnail = layoutPresetLook(builtin.id)!.thumbnail ?? thumbnail;
    }
  } else if (selected !== null) {
    const chosen = presets === null ? null : startPresetIn(presets, selected);
    if (chosen !== null) thumbnail = thumbnailOfParts(chosen.parts);
  }
  const iconed = withModIconSkins({ thumbnail }, skins).thumbnail!;
  return withFollowedAccent({ thumb: iconed }, accent).thumb!;
}
