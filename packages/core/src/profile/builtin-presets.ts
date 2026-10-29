/**
 * The built-in presets:
 * - **Stable+**: the gameplay as osu! stable shows it (the skin's HUD and key overlay), with
 *   only what stable lacks added: a live pp counter and a hit error bar.
 * - **Showcase**: for showcase videos: a map info bar across the top, the strain graph and the
 *   leaderboard on the left (the leaderboard also on the results), boxes for the combo, the
 *   unstable rate and the pp along the bottom, and a key overlay with trails.
 * - **Minimal**: only the score, accuracy, combo and pp, small, out of the way.
 *
 * All three keep the playfield, the skip button and the countdown. Showcase and Minimal are drawn
 * in the director theme (flat plates, condensed numbers) with the flat scenes (compact cards, the
 * showcase results with its large grade; Minimal's results only the grade and the figures);
 * Stable+ keeps the classic theme and scenes. A style a preset names that this version does not
 * have shows in its type's default style (`applyPreset`).
 */

import type { ElementType, VideoScene } from '../styles/element-types.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { PlacedElement } from '../layout/layout.ts';
import type { LayoutRect } from '../layout/resolution.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../theme/theme.ts';
import type { Preset } from './presets.ts';

function element(
  id: string,
  type: ElementType,
  style: string,
  rect: LayoutRect | null,
  options: OptionValues = {},
  scenes: VideoScene[] = ['gameplay'],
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
    scenes,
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

const CLASSIC_SCENES: Preset['scenes'] = {
  playerCard: { styleId: 'builtin:playerCard.centred', options: {} },
  beatmapCard: { styleId: 'builtin:beatmapCard.centred', options: {} },
  results: { styleId: 'builtin:results.classic', options: {} },
  failCard: { styleId: 'builtin:failCard.partial', options: {} },
};

/** The flat scenes of the director theme; `results` takes the showcase results' switches. */
function flatScenes(results: Preset['scenes']['results']['options'] = {}): Preset['scenes'] {
  return {
    playerCard: { styleId: 'builtin:playerCard.compact', options: {} },
    beatmapCard: { styleId: 'builtin:beatmapCard.compact', options: {} },
    results: { styleId: 'builtin:results.showcase', options: results },
    failCard: { styleId: 'builtin:failCard.compact', options: {} },
  };
}

const STABLE_PLUS: Preset = {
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
      element('hitError', 'hitError', 'classic', box(750, 1040, 420, 30)),
      element('pp', 'pp', 'plain', box(1736, 136, 170, 52), { size: 36 }),
    ],
  },
  scenes: CLASSIC_SCENES,
  theme: CLASSIC_THEME,
};

const SHOWCASE: Preset = {
  id: 'builtin:showcase',
  name: 'Showcase',
  description: 'For showcase videos: a map info bar, strain graph and leaderboard, boxes below.',
  layout: {
    elements: [
      PLAYFIELD,
      ...GAME_PROMPTS,
      element('mapInfo', 'mapInfo', 'broadcast', box(460, 0, 1000, 120)),
      element('strainGraph', 'strainGraph', 'area', box(14, 180, 320, 200)),
      element('leaderboard', 'leaderboard', 'avatar', box(6, 396, 340, 440), {}, [
        'gameplay',
        'results',
      ]),
      element('combo', 'combo', 'box', box(580, 996, 220, 64)),
      element('hitError', 'hitError', 'ur', box(820, 972, 280, 92)),
      element('pp', 'pp', 'box', box(1120, 996, 220, 64)),
      element('keys', 'keys', 'trail', box(1540, 400, 360, 96)),
    ],
  },
  scenes: flatScenes(),
  theme: DIRECTOR_THEME,
};

const MINIMAL: Preset = {
  id: 'builtin:minimal',
  name: 'Minimal',
  description: 'Score, accuracy, combo and pp, out of the way.',
  layout: {
    elements: [
      PLAYFIELD,
      ...GAME_PROMPTS,
      element('score', 'score', 'small', box(1676, 22, 220, 34)),
      element('accuracy', 'accuracy', 'small', box(1716, 62, 180, 30)),
      element('combo', 'combo', 'small', box(28, 1020, 160, 34)),
      element('pp', 'pp', 'plain', box(1726, 1008, 170, 52), { size: 30, plate: false }),
    ],
  },
  scenes: flatScenes({ strain: false, ranking: false, corners: false, ppSource: false }),
  theme: DIRECTOR_THEME,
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
 * (`applyPreset` copies what it gives).
 */
export const BUILTIN_PRESETS: readonly Readonly<Preset>[] = deepFreeze([
  STABLE_PLUS,
  SHOWCASE,
  MINIMAL,
]);
