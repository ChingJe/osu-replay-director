/**
 * Built-in layout presets: a whole look in one click, as a video editor's templates. A layout
 * preset is which elements the video has (a track each, with its clip's style, options and
 * place), the style of each scene and the component theme. Applying one gives tracks, scenes and
 * a theme the user can then change at will (`applyBuiltinLayoutPreset`); a changed look can be
 * saved as the user's own layout preset or exported as an `.ordlayout` file.
 *
 * Built-in layout presets may name styles that this version does not have yet; those clips and
 * scenes fall back to their type's default style, and the warnings say so.
 */

import type { LayoutPresetParts } from './layout-preset.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { resolveSceneLooks } from '../scenes/scene-styles.ts';
import type { SceneLooks } from '../scenes/scene-styles.ts';
import type { StyleRegistry, StyleWarning } from '../styles/registry.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { ThumbnailDesign } from '../thumbnail/design.ts';
import type { LayoutPresetTracks } from '../edit/preset-tracks.ts';
import { copyData } from '../field-checks.ts';

export interface BuiltinLayoutPreset {
  /** `builtin:<name>` for the application's own. */
  id: string;
  /** English, for the library. */
  name: string;
  description: string;
  /**
   * The tracks, the scenes (each one's style and option values) and the theme; the thumbnail's
   * design when the preset has a look of its own for it (without one the project keeps its own).
   */
  parts: Required<Pick<LayoutPresetParts, 'tracks' | 'scenes' | 'theme'>> &
    Pick<LayoutPresetParts, 'thumb'>;
}

/** What applying a preset changed of it: the scenes' styles (the clips' are resolved with the time line). */
export interface BuiltinLayoutPresetWarnings {
  scenes: { scene: SceneKind; style: StyleWarning }[];
}

/**
 * The tracks, scenes and theme of `preset`, the scenes resolved against `registry`: every scene
 * in a style it has, every option complete. The clips' looks are resolved once they are on a time
 * line (`resolveClipLooks`). Shares nothing with the preset.
 */
export function applyBuiltinLayoutPreset(
  preset: BuiltinLayoutPreset,
  registry: StyleRegistry,
): {
  tracks: LayoutPresetTracks;
  scenes: SceneLooks;
  theme: ComponentTheme;
  /** The preset's thumbnail design; null when it has none. */
  thumb: ThumbnailDesign | null;
  warnings: BuiltinLayoutPresetWarnings;
} {
  const { scenes, warnings: sceneWarnings } = resolveSceneLooks(preset.parts.scenes, registry);
  return {
    tracks: copyData(preset.parts.tracks),
    scenes,
    theme: copyData(preset.parts.theme),
    thumb: preset.parts.thumb === undefined ? null : copyData(preset.parts.thumb),
    warnings: { scenes: sceneWarnings },
  };
}
