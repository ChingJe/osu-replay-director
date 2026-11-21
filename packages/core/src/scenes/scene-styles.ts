/**
 * The styles of the scenes: a scene's style is its card. The built-in scene styles
 * (`builtin:playerCard.centred`…, listed in the style registry) each stand for a built-in
 * template; a style pack of a scene (an installed one) draws its own card. An export job carries
 * the packs it uses, so that a card of an installed pack, or a built-in style that changes later,
 * does not change a video already made.
 */

import { copyData } from '../field-checks.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { BUILTIN_STYLES } from '../style-pack/builtin-styles.ts';
import { defaultOptions, resolveOptions } from '../styles/option-schema.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleRegistry, StyleWarning } from '../styles/registry.ts';
import { builtinTemplate } from './builtin-templates.ts';
import { compactBeatmapCard, compactPlayerCard, showcaseResults } from './flat-templates.ts';
import type { SceneTemplate } from './scene-data.ts';

/** The style every scene of a video shares. */
export interface SceneStyle {
  /** Accent colour of the cards, `#rrggbb` (lower case). */
  accent: string;
  /** How the intro cards are laid out. */
  align: 'center' | 'left';
}

export const DEFAULT_SCENE_STYLE: Readonly<SceneStyle> = Object.freeze({
  accent: '#7cc4ff',
  align: 'center',
});

/** The built-in template each built-in scene style stands for. */
const BUILTIN_SCENE_TEMPLATES: Readonly<Record<string, () => SceneTemplate>> = {
  'builtin:playerCard.centred': () => builtinTemplate('playerCard', 'center'),
  'builtin:playerCard.left': () => builtinTemplate('playerCard', 'left'),
  'builtin:beatmapCard.centred': () => builtinTemplate('beatmapCard', 'center'),
  'builtin:beatmapCard.left': () => builtinTemplate('beatmapCard', 'left'),
  'builtin:results.classic': () => builtinTemplate('results', 'center'),
  'builtin:playerCard.compact': compactPlayerCard,
  'builtin:beatmapCard.compact': compactBeatmapCard,
  'builtin:results.showcase': showcaseResults,
};

/**
 * What a project, a layout preset or an export job keeps of a scene: its style and the style's
 * option values. The card itself is the style's: a built-in style (the application draws it) or
 * the style pack of an installed scene pack, which a job carries along (`ExportLook.stylePacks`).
 */
export interface SceneChoice {
  styleId: string;
  options: OptionValues;
}

/**
 * The template of a built-in scene style (a copy that shares nothing with the built-in data);
 * null for any other id. The built-in cards are drawn from templates until they are style
 * packs; a pack's style has none.
 */
export function sceneStyleTemplate(styleId: string): SceneTemplate | null {
  return Object.hasOwn(BUILTIN_SCENE_TEMPLATES, styleId)
    ? copyData(BUILTIN_SCENE_TEMPLATES[styleId]!())
    : null;
}

/**
 * A scene in a built-in style with every option of the style at its default; throws for a style
 * that is not one.
 */
export function builtinSceneChoice(kind: SceneKind, styleId: string): SceneChoice {
  const template = sceneStyleTemplate(styleId);
  if (template === null || template.kind !== kind) {
    throw new RangeError(`${styleId} is not a built-in style of the ${kind} scene`);
  }
  return { styleId, options: defaultOptions(BUILTIN_STYLES.get(styleId)?.options ?? []) };
}

/**
 * The scenes `choices` resolved against `registry`: each scene in a style the registry has (a
 * style it does not have, or one of another scene, falls back to the scene's default, and its
 * options to their defaults), every option complete. The warnings name the scenes that fell back.
 */
export function resolveSceneLooks(
  choices: Readonly<Record<SceneKind, Readonly<SceneChoice>>>,
  registry: StyleRegistry,
): {
  scenes: Record<SceneKind, SceneChoice>;
  warnings: { scene: SceneKind; style: StyleWarning }[];
} {
  const warnings: { scene: SceneKind; style: StyleWarning }[] = [];
  const scenes = {} as Record<SceneKind, SceneChoice>;
  for (const kind of SCENE_KINDS) {
    const given = choices[kind];
    const { style, warning } = resolveStyle(registry, kind, given.styleId);
    if (warning !== null) warnings.push({ scene: kind, style: warning });
    // Every scene has a built-in style, so `style` is never null.
    const options = resolveOptions(style!.options, warning === null ? given.options : {}).values;
    scenes[kind] = { styleId: style!.id, options };
  }
  return { scenes, warnings };
}

/** The style of the intro cards laid out to the left. */
export const LEFT_PLAYER_CARD = 'builtin:playerCard.left';

/**
 * The scenes of the settings the player has (one scene style for every card): the intro cards
 * centred or to the left, and the classic results.
 */
export function builtinSceneChoices(
  style: Pick<SceneStyle, 'align'>,
): Record<SceneKind, SceneChoice> {
  const left = style.align === 'left';
  return {
    playerCard: builtinSceneChoice(
      'playerCard',
      left ? LEFT_PLAYER_CARD : 'builtin:playerCard.centred',
    ),
    beatmapCard: builtinSceneChoice(
      'beatmapCard',
      left ? 'builtin:beatmapCard.left' : 'builtin:beatmapCard.centred',
    ),
    results: builtinSceneChoice('results', 'builtin:results.classic'),
  };
}
