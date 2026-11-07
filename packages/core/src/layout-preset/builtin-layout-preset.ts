/**
 * Built-in layout presets: a whole look in one click, as a video editor's templates. A layout
 * preset is which elements the video has, each one's style, options and place, the style of each
 * scene and the component theme. Applying one gives a layout, scenes and a theme the user can
 * then change at will (`applyBuiltinLayoutPreset`); a changed look can be saved as the user's own
 * layout preset or exported as an `.ordlayout` file.
 *
 * Built-in layout presets may name styles that this version does not have yet; those elements
 * and scenes fall back to their type's default style (an element whose type has no style yet is
 * left out), and the warnings say so.
 */

import type { VideoLayout } from '../layout/layout.ts';
import { resolveLayout } from '../layout/resolve-layout.ts';
import type { ElementWarning } from '../layout/resolve-layout.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { resolveSceneLooks } from '../scenes/scene-styles.ts';
import type { SceneChoice, SceneLook } from '../scenes/scene-styles.ts';
import type { StyleRegistry, StyleWarning } from '../styles/registry.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { copyData } from '../field-checks.ts';

export interface BuiltinLayoutPreset {
  /** `builtin:<name>` for the application's own. */
  id: string;
  /** English, for the library. */
  name: string;
  description: string;
  layout: VideoLayout;
  /** Each scene's style and its option values (the card is the style's template). */
  scenes: Record<SceneKind, SceneChoice>;
  theme: ComponentTheme;
}

/** What applying a preset changed of it: the elements' and the scenes' styles and options. */
export interface BuiltinLayoutPresetWarnings {
  elements: ElementWarning[];
  scenes: { scene: SceneKind; style: StyleWarning }[];
}

/**
 * The layout, scenes and theme of `preset`, resolved against `registry`: every element and
 * scene in a style it has, every option complete (see `resolveLayout`), each scene with its
 * style's template. Shares nothing with the preset.
 */
export function applyBuiltinLayoutPreset(
  preset: BuiltinLayoutPreset,
  registry: StyleRegistry,
): {
  layout: VideoLayout;
  scenes: Record<SceneKind, SceneLook>;
  theme: ComponentTheme;
  warnings: BuiltinLayoutPresetWarnings;
} {
  const { layout, warnings: elements } = resolveLayout(copyData(preset.layout), registry);
  const { scenes, warnings: sceneWarnings } = resolveSceneLooks(preset.scenes, registry);
  return {
    layout,
    scenes,
    theme: copyData(preset.theme),
    warnings: { elements, scenes: sceneWarnings },
  };
}
