/**
 * The built-in presets:
 * - **Stable+**: the gameplay as osu! stable shows it (the skin's HUD and key overlay), with
 *   only what stable lacks added: a live pp counter and a hit error bar.
 * - **Showcase**: for showcase videos: a map info bar across the top, the strain graph and the
 *   leaderboard on the left, boxes for the combo, the unstable rate and the pp along the bottom,
 *   and a key overlay with trails.
 * - **Arc** (and each set of styles that follows it, `SETS`): the twelve information elements in the Arc set of styles (`sets/`): a bar across the
 *   top with the player, the numbers either side of it, the strain graph and the leaderboard in
 *   the left column, the keys in the right one, and the combo, the hit error module and the pp
 *   along the bottom; none of them inside the playfield.
 * - **No HUD**: the playfield and the cursor alone, for map showcases and edits. The beatmap's
 *   countdown stays, as part of the map; the skip button, a prompt of the game, does not.
 *
 * Stable+, Showcase and Arc keep the playfield, the skip button and the countdown. Showcase is
 * drawn in the director theme (flat plates, condensed type) with the flat scenes (compact cards,
 * the showcase results with its large grade) and Arc in its own theme with the same scenes;
 * Stable+ and No HUD keep the classic theme and scenes.
 * A preset has no tracks and no time line rules: applying one lays the elements of its layout
 * on the project's time line by the rules of a new one (`reconcileElementClips`).
 *
 * A style a preset names that this version does not have shows in its type's default style
 * (`applyBuiltinLayoutPreset`).
 */

import type { ElementType } from '../styles/element-types.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { PlacedElement } from '../layout/layout.ts';
import type { LayoutRect } from '../layout/resolution.ts';
import { SET_BOXES, SET_ELEMENT_TYPES } from '../style-pack/builtin/sets/geometry.ts';
import type { SetElementType } from '../style-pack/builtin/sets/geometry.ts';
import type { CardTokens } from '../style-pack/builtin/cards/tokens.ts';
import { SETS } from '../style-pack/builtin/sets/index.ts';
import type { SetTokens } from '../style-pack/builtin/sets/token-types.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../theme/theme.ts';
import type { BuiltinLayoutPreset } from './builtin-layout-preset.ts';

function element(
  id: string,
  type: ElementType,
  style: string,
  rect: LayoutRect | null,
  options: OptionValues = {},
): PlacedElement {
  return {
    id,
    type,
    styleId: `builtin:${type}.${style}`,
    options,
    rect,
    anchor: 'auto',
    rotation: 0,
    opacity: 1,
    locked: false,
    name: null,
    visible: true,
    scenes: ['gameplay'],
  };
}

function box(x: number, y: number, width: number, height: number): LayoutRect {
  return { x, y, width, height };
}

/** What every preset keeps: the playfield, then the skip button and the countdown on top. */
const PLAYFIELD = element('playfield', 'playfield', 'stable', null);
const GAME_PROMPTS = [
  element('skip', 'skip', 'skin', null),
  element('countdown', 'countdown', 'classic', null),
];

const CLASSIC_SCENES: BuiltinLayoutPreset['scenes'] = {
  playerCard: { styleId: 'builtin:playerCard.classic', options: {} },
  beatmapCard: { styleId: 'builtin:beatmapCard.classic', options: {} },
  results: { styleId: 'builtin:results.classic', options: {} },
};

/** The flat scenes of the director theme. */
const FLAT_SCENES: BuiltinLayoutPreset['scenes'] = {
  playerCard: { styleId: 'builtin:playerCard.compact', options: {} },
  beatmapCard: { styleId: 'builtin:beatmapCard.compact', options: {} },
  results: { styleId: 'builtin:results.showcase', options: {} },
};

const STABLE_PLUS: BuiltinLayoutPreset = {
  id: 'builtin:stable-plus',
  name: 'Stable+',
  description: 'Looks like stable gameplay, plus a live pp counter.',
  layout: {
    elements: [
      PLAYFIELD,
      element('skinScore', 'score', 'skin', null),
      element('skinAccuracy', 'accuracy', 'skin', null),
      element('skinProgress', 'progress', 'skin', null),
      element('skinHealth', 'health', 'skin', null),
      element('skinCombo', 'combo', 'skin', null),
      element('skinKeys', 'keys', 'skin', null),
      ...GAME_PROMPTS,
      element('hitError', 'hitError', 'game', box(625, 1053, 670, 27)),
      element('pp', 'pp', 'plain', box(1736, 136, 170, 52), { size: 36 }),
    ],
  },
  scenes: CLASSIC_SCENES,
  theme: CLASSIC_THEME,
};

const SHOWCASE: BuiltinLayoutPreset = {
  id: 'builtin:showcase',
  name: 'Showcase',
  description: 'For showcase videos: a map info bar, strain graph and leaderboard, boxes below.',
  layout: {
    elements: [
      PLAYFIELD,
      ...GAME_PROMPTS,
      element('mapInfo', 'mapInfo', 'broadcast', box(460, 0, 1000, 120)),
      element('strainGraph', 'strainGraph', 'area', box(14, 180, 320, 200)),
      // In the gameplay only: the showcase results draw their own leaderboard where it would be.
      element('leaderboard', 'leaderboard', 'avatar', box(6, 396, 340, 440)),
      element('combo', 'combo', 'box', box(580, 996, 220, 64)),
      element('hitError', 'hitError', 'ur', box(820, 972, 280, 92)),
      element('pp', 'pp', 'box', box(1120, 996, 220, 64)),
      element('keys', 'keys', 'trail', box(1540, 400, 360, 96)),
    ],
  },
  scenes: FLAT_SCENES,
  theme: DIRECTOR_THEME,
};

/** The three cards of a look of the cards (`arc`, `block`, `hairline` or `arcade`), at their defaults. */
function cardScenes(look: CardTokens['id']): BuiltinLayoutPreset['scenes'] {
  return {
    playerCard: { styleId: `builtin:playerCard.${look}`, options: {} },
    beatmapCard: { styleId: `builtin:beatmapCard.${look}`, options: {} },
    results: { styleId: `builtin:results.${look}`, options: {} },
  };
}

/** An element of a set, in the box every set draws it in (so at its natural size). */
function setElement(tokens: SetTokens, type: SetElementType): PlacedElement {
  const { x, y, width, height } = SET_BOXES[type];
  return element(type, type, tokens.id, box(x, y, width, height));
}

/**
 * The layout preset of a set: its twelve packs in their boxes, the cards of its look and the
 * theme the set comes with.
 */
function setPreset(tokens: SetTokens): BuiltinLayoutPreset {
  return {
    id: `builtin:${tokens.id}`,
    name: tokens.name,
    description: tokens.description,
    layout: {
      elements: [
        PLAYFIELD,
        ...GAME_PROMPTS,
        ...SET_ELEMENT_TYPES.map((type) => setElement(tokens, type)),
      ],
    },
    scenes: cardScenes(tokens.id as CardTokens['id']),
    theme: tokens.theme,
  };
}

/** One preset for each set of styles, in the order of `SETS`. */
const SET_PRESETS: readonly BuiltinLayoutPreset[] = SETS.map(setPreset);

const NO_HUD: BuiltinLayoutPreset = {
  id: 'builtin:no-hud',
  name: 'No HUD',
  description: 'Clean gameplay for map showcases and edits: no score, combo or other overlays.',
  layout: {
    elements: [PLAYFIELD, element('countdown', 'countdown', 'classic', null)],
  },
  scenes: CLASSIC_SCENES,
  theme: CLASSIC_THEME,
};

/** `value` with every object in it frozen, so that shared built-in data cannot be changed. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const entry of Object.values(value)) deepFreeze(entry);
  }
  return value;
}

/**
 * The built-in presets, in the order the library lists them; frozen all the way down
 * (`applyBuiltinLayoutPreset` copies what it gives).
 */
export const BUILTIN_LAYOUT_PRESETS: readonly Readonly<BuiltinLayoutPreset>[] = deepFreeze([
  STABLE_PLUS,
  SHOWCASE,
  ...SET_PRESETS,
  NO_HUD,
]);
