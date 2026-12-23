/**
 * Values a real play can have that the states of the look checks leave out: scores of nine and ten
 * digits, four digits of misses, 100.00% with SS, no star rating beside many mods. For the font matrices,
 * which draw them in every shipped font.
 */
import { middle } from '../src/style-folders/hud-states.ts';
import { SAMPLE_SCENE_DATA } from '../src/scenes/sample-scene-data.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { sceneFacts } from '../src/thumbnail/thumbnail-data.ts';
import type { CardState } from './card-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import type { ThumbnailState } from './thumbnail-states.ts';

const BASE = SAMPLE_SCENE_DATA;

function card(
  name: string,
  play: Partial<SceneData['play']>,
  beatmap: Partial<SceneData['beatmap']> = {},
): CardState {
  return {
    name: `rare, ${name}`,
    options: {},
    time: 'settle',
    extreme: true,
    data: {
      ...BASE,
      beatmap: { ...BASE.beatmap, ...beatmap },
      play: { ...BASE.play, ...play },
    },
  };
}

const mods = (...acronyms: string[]) => acronyms.map((acronym) => ({ acronym }));

export const RARE_CARDS: readonly CardState[] = [
  card('nine digits', { score: 888_888_888 }),
  card('ten digits', { score: 2_147_483_647 }),
  card('misses', {
    counts: { count300: 1200, count100: 1234, count50: 1234, countMiss: 1234 },
    grade: 'D',
  }),
  card('perfect', {
    accuracy: 1,
    grade: 'X',
    counts: { count300: 1200, count100: 0, count50: 0, countMiss: 0 },
  }),
  card(
    'no stars',
    { mods: [{ acronym: 'DT', settings: { speed_change: 1.37 } }, ...mods('HD', 'HR', 'FL')] },
    { stars: null, strains: null, title: 'Paper Lanterns Over the Quiet Harbour' },
  ),
];

function hud(name: string, values: Record<string, Value>, only?: PackState['only']): PackState {
  return {
    name: `rare, ${name}`,
    values,
    extreme: true,
    ...(only === undefined ? {} : { only }),
  };
}

const PERFECT = {
  accuracy: 1,
  'accuracy.text': '100.00',
  grade: 'SS',
  'grade.colour': colourOfHex('#f1c94a')!,
};

/** The sample leaderboard with `changes` in every row. */
function board(name: string, changes: Record<string, Value>): PackState {
  const rows = middle()['leaderboard.rows'] as readonly Record<string, Value>[];
  return hud(name, { 'leaderboard.rows': rows.map((row) => ({ ...row, ...changes })) as Value }, [
    'leaderboard',
  ]);
}

export const RARE_HUD: readonly PackState[] = [
  hud('nine digits', { score: 888_888_888 }),
  hud('misses', {
    'count.miss': 1234,
    'count.ok': 1234,
    'count.meh': 1234,
    'count.sliderBreak': 1234,
  }),
  hud('perfect', PERFECT),
  board('board misses', { 'count.miss': 1234, 'combo.max': 12_345 }),
  board('board perfect', { ...PERFECT, 'count.miss': 0 }),
  board('board nine digits', { score: 888_888_888, 'score.total': 888_888_888 }),
];

export const RARE_THUMBNAILS: readonly ThumbnailState[] = RARE_CARDS.map((state) => ({
  name: state.name,
  facts: sceneFacts(state.data, 'Sample skin', 0, null),
  images: { avatar: true, background: true },
  extreme: true,
}));
