/**
 * Built-in layout presets: a whole look in one click, as a video editor's templates. A layout
 * preset is which elements the video has (a track each, with its clip's style, options and
 * place; the theme is the clip's own) and the style and theme of each scene. Applying one gives
 * tracks and scenes the user can then change at will (`applyBuiltinLayoutPreset`); a changed look can be
 * saved as the user's own layout preset or exported as an `.ordlayout` file.
 *
 * Built-in layout presets may name styles that this version does not have yet; those clips and
 * scenes fall back to their type's default style, and the warnings say so.
 */

import {
  LAYOUT_PRESET_FORMAT,
  kindFields,
  kindOfLayoutPreset,
  shapeOfLayoutPreset,
} from './layout-preset.ts';
import type { LayoutPreset, LayoutPresetParts } from './layout-preset.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { resolveSceneLooks } from '../style-packs/scene-styles.ts';
import type { SceneLooks } from '../style-packs/scene-styles.ts';
import type { StyleRegistry, StyleWarning } from '../styles/registry.ts';
import type { ThumbnailDesign } from '../thumbnail/design.ts';
import type { LayoutPresetTracks } from '../edit/preset-tracks.ts';
import { copyData } from '../field-checks.ts';

export interface BuiltinLayoutPreset {
  /** `builtin:<name>` for the application's own. */
  id: string;
  /** English, for the library. */
  name: string;
  /** Empty for those of two plays, which are the looks of one play side by side. */
  description: string;
  /** Absent: for horizontal videos, as a saved layout preset's. */
  shape?: 'vertical';
  /** Absent: for videos of one play. */
  plays?: 2;
  /**
   * The tracks and the scenes (each one's style, option values and theme); the thumbnail's
   * design when the preset has a look of its own for it (without one the project keeps its own).
   */
  parts: Required<Pick<LayoutPresetParts, 'tracks' | 'scenes'>> & Pick<LayoutPresetParts, 'thumb'>;
}

/** What applying a preset changed of it: the scenes' styles (the clips' are resolved with the time line). */
export interface BuiltinLayoutPresetWarnings {
  scenes: { scene: SceneKind; style: StyleWarning }[];
}

/**
 * The tracks and scenes of `preset`, the scenes resolved against `registry`: every scene
 * in a style it has, every option complete. The clips' looks are resolved once they are on a time
 * line (`resolveClipLooks`). Shares nothing with the preset.
 */
export function applyBuiltinLayoutPreset(
  preset: BuiltinLayoutPreset,
  registry: StyleRegistry,
): {
  tracks: LayoutPresetTracks;
  scenes: SceneLooks;
  /** The preset's thumbnail design; null when it has none. */
  thumb: ThumbnailDesign | null;
  warnings: BuiltinLayoutPresetWarnings;
} {
  const { scenes, warnings: sceneWarnings } = resolveSceneLooks(
    preset.parts.scenes,
    registry,
    shapeOfLayoutPreset(preset),
  );
  return {
    tracks: copyData(preset.parts.tracks),
    scenes,
    thumb: preset.parts.thumb === undefined ? null : copyData(preset.parts.thumb),
    warnings: { scenes: sceneWarnings },
  };
}

/**
 * A built-in layout preset as a layout preset, so that the command line applies it as the app
 * does (the same parts, as a saved layout preset's are applied). Built-in ones have no skin,
 * export settings, files or style packs. The manifest is only a stand-in: it is never saved or
 * shown.
 */
export function builtinAsLayoutPreset(builtin: Readonly<BuiltinLayoutPreset>): LayoutPreset {
  const { tracks, scenes, thumb } = builtin.parts;
  return {
    format: LAYOUT_PRESET_FORMAT,
    ...kindFields(kindOfLayoutPreset(builtin)),
    manifest: {
      name: builtin.name,
      author: '',
      createdAt: new Date(0).toISOString(),
      appVersion: 'builtin',
      description: builtin.description,
      baseLayoutPreset: builtin.id,
    },
    parts: copyData({ tracks, scenes, ...(thumb === undefined ? {} : { thumb }) }),
    assets: [],
    stylePacks: [],
  };
}
