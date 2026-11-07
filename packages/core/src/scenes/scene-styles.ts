/**
 * The styles of the scenes: a scene's style is its card, the template of elements it places
 * (see `SceneTemplate`). The built-in scene styles (`builtin:playerCard.centred`…, listed in the
 * style registry) each stand for a built-in template; a video carries the templates themselves,
 * so that a card the user edits, or a built-in template that changes later, does not change a
 * video already made.
 */

import type { FailureStyle } from '../edit/play-facts.ts';
import { copyData } from '../field-checks.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import { defaultOptions, resolveOptions } from '../styles/option-schema.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleRegistry, StyleWarning } from '../styles/registry.ts';
import { builtinTemplate } from './builtin-templates.ts';
import {
  compactBeatmapCard,
  compactFailCard,
  compactPlayerCard,
  showcaseResults,
} from './flat-templates.ts';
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
  'builtin:playerCard.centred': () => builtinTemplate('playerCard', 'freeze', 'center'),
  'builtin:playerCard.left': () => builtinTemplate('playerCard', 'freeze', 'left'),
  'builtin:beatmapCard.centred': () => builtinTemplate('beatmapCard', 'freeze', 'center'),
  'builtin:beatmapCard.left': () => builtinTemplate('beatmapCard', 'freeze', 'left'),
  'builtin:results.classic': () => builtinTemplate('results', 'freeze', 'center'),
  'builtin:failCard.failed': () => builtinTemplate('failCard', 'classic', 'center'),
  'builtin:failCard.partial': () => builtinTemplate('failCard', 'freeze', 'center'),
  'builtin:playerCard.compact': compactPlayerCard,
  'builtin:beatmapCard.compact': compactBeatmapCard,
  'builtin:results.showcase': showcaseResults,
  'builtin:failCard.compact': compactFailCard,
};

/**
 * The choice of a scene's look that a project or a layout preset keeps: the style and its option values
 * (the card is the style's template).
 */
export interface SceneChoice {
  styleId: string;
  options: OptionValues;
}

/** A scene of a video: its style, the style's option values, and the template it draws. */
export interface SceneLook {
  styleId: string;
  options: Readonly<Record<string, number | string | boolean>>;
  template: SceneTemplate;
}

/**
 * The template of a built-in scene style (a copy that shares nothing with the built-in data);
 * null for any other id.
 */
export function sceneStyleTemplate(styleId: string): SceneTemplate | null {
  return Object.hasOwn(BUILTIN_SCENE_TEMPLATES, styleId)
    ? copyData(BUILTIN_SCENE_TEMPLATES[styleId]!())
    : null;
}

/**
 * A scene in a built-in style, with its template and every option of the style at its default;
 * throws for a style that is not one.
 */
export function builtinSceneLook(kind: SceneKind, styleId: string): SceneLook {
  const template = sceneStyleTemplate(styleId);
  if (template === null || template.kind !== kind) {
    throw new RangeError(`${styleId} is not a built-in style of the ${kind} scene`);
  }
  return { styleId, options: defaultOptions(BUILTIN_STYLES.get(styleId)?.options ?? []), template };
}

/**
 * The looks of `choices`, resolved against `registry`: each scene in a style it has (a style it
 * does not have falls back to the scene's default, and its options to their defaults), every
 * option complete, with the style's template. The warnings name the scenes that fell back.
 */
export function resolveSceneLooks(
  choices: Readonly<Record<SceneKind, Readonly<SceneChoice>>>,
  registry: StyleRegistry,
): { scenes: Record<SceneKind, SceneLook>; warnings: { scene: SceneKind; style: StyleWarning }[] } {
  const warnings: { scene: SceneKind; style: StyleWarning }[] = [];
  const scenes = {} as Record<SceneKind, SceneLook>;
  for (const kind of SCENE_KINDS) {
    const given = choices[kind];
    const { style, warning } = resolveStyle(registry, kind, given.styleId);
    if (warning !== null) warnings.push({ scene: kind, style: warning });
    // Every scene has a built-in style, so `style` is never null.
    const look = builtinSceneLook(kind, style!.id);
    const options = resolveOptions(style!.options, warning === null ? given.options : {}).values;
    scenes[kind] = { ...look, options };
  }
  return { scenes, warnings };
}

/** The choices of `scenes`: each one's style and option values (copies). */
export function sceneChoices(
  scenes: Readonly<Record<SceneKind, Pick<SceneLook, 'styleId' | 'options'>>>,
): Record<SceneKind, SceneChoice> {
  const choices = {} as Record<SceneKind, SceneChoice>;
  for (const kind of SCENE_KINDS) {
    choices[kind] = { styleId: scenes[kind].styleId, options: { ...scenes[kind].options } };
  }
  return choices;
}

/** The style of the intro cards laid out to the left. */
export const LEFT_PLAYER_CARD = 'builtin:playerCard.left';

/**
 * The scenes of the settings the player has (one scene style for every card, and a failure
 * style): the intro cards centred or to the left, the classic results, and the failure card of
 * the failure style.
 */
export function builtinSceneLooks(
  style: Pick<SceneStyle, 'align'>,
  failureStyle: FailureStyle,
): Record<SceneKind, SceneLook> {
  const left = style.align === 'left';
  return {
    playerCard: builtinSceneLook(
      'playerCard',
      left ? LEFT_PLAYER_CARD : 'builtin:playerCard.centred',
    ),
    beatmapCard: builtinSceneLook(
      'beatmapCard',
      left ? 'builtin:beatmapCard.left' : 'builtin:beatmapCard.centred',
    ),
    results: builtinSceneLook('results', 'builtin:results.classic'),
    failCard: builtinSceneLook(
      'failCard',
      failureStyle === 'classic' ? 'builtin:failCard.failed' : 'builtin:failCard.partial',
    ),
  };
}
