/**
 * Presets: a whole look in one click, as a video editor's templates. A preset is which elements
 * the video has, each one's style, options and place, the style of each scene and the component
 * theme. Applying one gives a layout, scenes and a theme the user can then change at will
 * (`applyPreset`); a changed look can be saved as the user's own preset or exported as a style
 * profile.
 *
 * Presets may name styles that this version does not have yet; those elements and scenes fall
 * back to their type's default style (an element whose type has no style yet is left out), and
 * the warnings say so.
 */

import type { VideoLayout } from '../layout/layout.ts';
import { resolveLayout } from '../layout/resolve-layout.ts';
import type { ElementWarning } from '../layout/resolve-layout.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { builtinSceneLook } from '../scenes/scene-styles.ts';
import type { SceneLook } from '../scenes/scene-styles.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import { resolveOptions } from '../styles/option-schema.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleRegistry, StyleWarning } from '../styles/registry.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { copyData } from '../field-checks.ts';

export interface Preset {
  /** `builtin:<name>` for the application's own. */
  id: string;
  /** English, for the library. */
  name: string;
  description: string;
  layout: VideoLayout;
  /** Each scene's style and its option values (the card is the style's template). */
  scenes: Record<SceneKind, { styleId: string; options: OptionValues }>;
  theme: ComponentTheme;
}

/** What applying a preset changed of it: the elements' and the scenes' styles and options. */
export interface PresetWarnings {
  elements: ElementWarning[];
  scenes: { scene: SceneKind; style: StyleWarning }[];
}

/**
 * The layout, scenes and theme of `preset`, resolved against `registry`: every element and
 * scene in a style it has, every option complete (see `resolveLayout`), each scene with its
 * style's template. Shares nothing with the preset.
 */
export function applyPreset(
  preset: Preset,
  registry: StyleRegistry,
): {
  layout: VideoLayout;
  scenes: Record<SceneKind, SceneLook>;
  theme: ComponentTheme;
  warnings: PresetWarnings;
} {
  const { layout, warnings: elements } = resolveLayout(copyData(preset.layout), registry);
  const sceneWarnings: PresetWarnings['scenes'] = [];
  const scenes = {} as Record<SceneKind, SceneLook>;
  for (const kind of SCENE_KINDS) {
    const given = preset.scenes[kind];
    const { style, warning } = resolveStyle(registry, kind, given.styleId);
    if (warning !== null) sceneWarnings.push({ scene: kind, style: warning });
    // Every scene has a built-in style, so `style` is never null.
    const look = builtinSceneLook(kind, style!.id);
    const options = resolveOptions(style!.options, warning === null ? given.options : {}).values;
    scenes[kind] = { ...look, options };
  }
  return {
    layout,
    scenes,
    theme: copyData(preset.theme),
    warnings: { elements, scenes: sceneWarnings },
  };
}
