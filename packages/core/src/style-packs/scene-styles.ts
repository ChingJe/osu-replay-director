/**
 * The styles of the scenes: a scene's style is its card, a built-in style pack
 * (`builtin:playerCard.arc`…) or an installed one. An export job carries the packs it uses, so
 * that a card of an installed pack, or a built-in style that changes later, does not change a
 * video already made.
 */

import type { SceneKind } from '../scene-kinds.ts';
import { copyData } from '../field-checks.ts';
import { CLASSIC_THEME } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { BUILTIN_STYLES } from './builtin-styles.ts';
import { defaultOptions, resolveOptions } from '../styles/option-schema.ts';
import type { OptionIssue, OptionValues } from '../styles/option-schema.ts';
import type { CardBehind } from '../scenes/card-behind.ts';
import { hiddenModsOf } from '../scenes/hidden-mods.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import { keptByStandIn, resolveStoredOptions } from '../scenes/stored-options.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleRegistry, StyleWarning } from '../styles/registry.ts';

/**
 * What a project, a layout preset or an export job keeps of a scene: its style and the style's
 * option values. The card itself is the style's: a built-in style (the application draws it) or
 * the style pack of an installed scene pack, which a job carries along (`ExportLook.stylePacks`).
 */
export interface SceneChoice {
  styleId: string;
  options: OptionValues;
  /** The component theme a card of this look is drawn with. */
  theme: ComponentTheme;
  /**
   * The skin whose mod icons a card of this look draws (a library id, as a card clip's `skinId`);
   * absent: text badges. A project keeps the id; a saved layout preset keeps the name instead
   * (`skinName`) and never an id.
   */
  skinId?: string;
  /** The mods a card of this look leaves out of what it reads of the play (`SceneClip.hiddenMods`); absent: none. */
  hiddenMods?: string[];
  /**
   * What a card of this look does to the picture under it (`SceneClip.behind`), 0 and 0 for nothing;
   * absent: the look does not say, and a card that takes it keeps its own.
   */
  behind?: CardBehind;
  /**
   * Only in a saved layout preset: the name of the skin whose mod icons the cards draw. Laying the
   * preset turns it into the `skinId` of the skin of this library that has the name.
   */
  skinName?: string;
}

/**
 * A scene in a built-in style with every option of the style at its default, drawn with a copy of
 * `theme`; throws for a style that is not one.
 */
export function builtinSceneChoice(
  kind: SceneKind,
  styleId: string,
  theme: Readonly<ComponentTheme> = CLASSIC_THEME,
): SceneChoice {
  const style = BUILTIN_STYLES.get(styleId);
  if (style === undefined || style.type !== kind) {
    throw new RangeError(`${styleId} is not a built-in style of the ${kind} scene`);
  }
  return { styleId, options: defaultOptions(style.options), theme: copyData(theme) };
}

/**
 * One scene's choice resolved against `registry`: a style the registry has (a style it does not
 * have, or one of another scene, falls back to the scene's default in a video of `shape`, and then
 * the options start from their defaults), every option complete. `warning` says what the style fell back from; null
 * when it did not.
 */
export function resolveSceneChoice(
  kind: SceneKind,
  choice: Readonly<SceneChoice>,
  registry: StyleRegistry,
  shape: FrameShape = 'horizontal',
): { choice: SceneChoice; warning: StyleWarning | null; issues: OptionIssue[] } {
  const { style, warning } = resolveStyle(registry, kind, choice.styleId, {
    options: choice.options,
    shape,
  });
  // Every scene has a built-in style, so `style` is never null.
  // A style that fell back starts from its defaults: another style's values mean nothing to it.
  const resolved =
    warning === null
      ? resolveStoredOptions(style!, choice.options)
      : resolveOptions(style!.options, keptByStandIn(style!, choice.options));
  const hidden = hiddenModsOf(choice.hiddenMods);
  return {
    choice: {
      styleId: style!.id,
      options: resolved.values,
      theme: copyData(choice.theme) as ComponentTheme,
      ...(choice.skinId === undefined ? {} : { skinId: choice.skinId }),
      ...(hidden.length === 0 ? {} : { hiddenMods: hidden }),
      ...(choice.behind === undefined ? {} : { behind: { ...choice.behind } }),
    },
    warning,
    issues: resolved.issues,
  };
}

/**
 * Each kind of card's looks, in the order of its cards on the time line (the first card's first,
 * at least one for every kind): what a project keeps for new cards and what a layout preset saves.
 */
export type SceneLooks = Record<SceneKind, SceneChoice[]>;

/**
 * `looks` resolved against `registry` (see `resolveSceneChoice`), every look of every kind. The
 * warnings name the kinds whose looks fell back (once for each look that did).
 */
export function resolveSceneLooks(
  looks: Readonly<Record<SceneKind, readonly Readonly<SceneChoice>[]>>,
  registry: StyleRegistry,
): {
  scenes: SceneLooks;
  warnings: { scene: SceneKind; style: StyleWarning }[];
} {
  const warnings: { scene: SceneKind; style: StyleWarning }[] = [];
  const scenes = {} as SceneLooks;
  for (const kind of SCENE_KINDS) {
    scenes[kind] = looks[kind].map((given) => {
      const resolved = resolveSceneChoice(kind, given, registry);
      if (resolved.warning !== null) warnings.push({ scene: kind, style: resolved.warning });
      return resolved.choice;
    });
  }
  return { scenes, warnings };
}

/** The scenes of a video nobody has changed: the Arc cards, every option at its default, in `theme`. */
export function builtinSceneChoices(
  theme: Readonly<ComponentTheme> = CLASSIC_THEME,
): Record<SceneKind, SceneChoice> {
  return {
    playerCard: builtinSceneChoice('playerCard', 'builtin:playerCard.arc', theme),
    beatmapCard: builtinSceneChoice('beatmapCard', 'builtin:beatmapCard.arc', theme),
    results: builtinSceneChoice('results', 'builtin:results.arc', theme),
  };
}

/** The looks of a video nobody has changed: one Arc look for each kind of card, in `theme`. */
export function builtinSceneLooks(theme: Readonly<ComponentTheme> = CLASSIC_THEME): SceneLooks {
  const first = builtinSceneChoices(theme);
  return {
    playerCard: [first.playerCard],
    beatmapCard: [first.beatmapCard],
    results: [first.results],
  };
}
