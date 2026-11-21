/**
 * The built-in cards as the frame tree they draw in some states, in snapshot files: a
 * change to what a card draws shows up as a change to its file, to be read and then accepted
 * (`vitest -u`). The frame is what the pack's expressions work out (the texts measured with the
 * fixtures' fixed-width font) and does not depend on the platform or the graphics card.
 */
import { describe, it } from 'vitest';
import { LEGACY_SAMPLE_SCENE_DATA as SAMPLE_SCENE_DATA } from '../../../test-support/legacy-scene-data.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { BEATMAP_CARD_CLASSIC } from '../src/style-pack/builtin/scenes/beatmap-card-classic.ts';
import { BEATMAP_CARD_COMPACT } from '../src/style-pack/builtin/scenes/beatmap-card-compact.ts';
import { PLAYER_CARD_CLASSIC } from '../src/style-pack/builtin/scenes/player-card-classic.ts';
import { PLAYER_CARD_COMPACT } from '../src/style-pack/builtin/scenes/player-card-compact.ts';
import { sceneValues } from '../src/style-pack/run/scene-values.ts';
import { themeColour, themeValues } from '../src/style-pack/run/theme-values.ts';
import type { Value } from '../src/style-pack/run/values.ts';
import type { StylePackManifest } from '../src/style-pack/types.ts';
import { outline } from './set-pack-outline.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

const OFFLINE: SceneData = {
  ...SAMPLE_SCENE_DATA,
  player: { ...SAMPLE_SCENE_DATA.player, online: null },
  beatmap: { ...SAMPLE_SCENE_DATA.beatmap, online: null },
  online: null,
};

/** The sample play with a wide star rating and eight mods, Classic among them. */
const BUSY: SceneData = {
  ...SAMPLE_SCENE_DATA,
  beatmap: { ...SAMPLE_SCENE_DATA.beatmap, stars: 123456.78 },
  play: {
    ...SAMPLE_SCENE_DATA.play,
    client: 'lazer',
    mods: ['CL', 'HD', 'HR', 'DT', 'FL', 'SD', 'NF', 'ZZ'].map((acronym) => ({ acronym })),
  },
};

interface State {
  readonly name: string;
  readonly data: SceneData;
  readonly options: Record<string, boolean | string>;
  readonly time: number;
  readonly theme?: ComponentTheme;
}

/** The moments and plays a card is shown in: entering, settled, without the API, in another theme. */
const STATES: Record<string, readonly State[]> = {
  'playerCard.classic': [
    { name: 'centred, settled', data: SAMPLE_SCENE_DATA, options: { align: 'center' }, time: 4000 },
    { name: 'left, settled', data: SAMPLE_SCENE_DATA, options: { align: 'left' }, time: 4000 },
    { name: 'centred, entering', data: SAMPLE_SCENE_DATA, options: { align: 'center' }, time: 900 },
    { name: 'centred, without the API', data: OFFLINE, options: { align: 'center' }, time: 4000 },
    {
      name: 'left, director theme',
      data: SAMPLE_SCENE_DATA,
      options: { align: 'left' },
      time: 4000,
      theme: DIRECTOR_THEME,
    },
  ],
  'playerCard.compact': [
    { name: 'default, settled', data: SAMPLE_SCENE_DATA, options: {}, time: 3500 },
    {
      name: 'with the plays per month',
      data: SAMPLE_SCENE_DATA,
      options: { stats: true, playCount: true },
      time: 3500,
    },
    {
      name: 'plays per month without the stats',
      data: SAMPLE_SCENE_DATA,
      options: { stats: false, playCount: true },
      time: 3500,
    },
    { name: 'entering', data: SAMPLE_SCENE_DATA, options: {}, time: 800 },
    { name: 'without the API', data: OFFLINE, options: {}, time: 3500 },
  ],
  'beatmapCard.classic': [
    { name: 'centred, settled', data: SAMPLE_SCENE_DATA, options: { align: 'center' }, time: 3000 },
    { name: 'left, settled', data: SAMPLE_SCENE_DATA, options: { align: 'left' }, time: 3000 },
    { name: 'centred, entering', data: SAMPLE_SCENE_DATA, options: { align: 'center' }, time: 800 },
    { name: 'centred, without the API', data: OFFLINE, options: { align: 'center' }, time: 3000 },
    {
      name: 'centred, wide stars and many mods',
      data: BUSY,
      options: { align: 'center' },
      time: 3000,
    },
    {
      name: 'left, director theme',
      data: SAMPLE_SCENE_DATA,
      options: { align: 'left' },
      time: 3000,
      theme: DIRECTOR_THEME,
    },
  ],
  'beatmapCard.compact': [
    { name: 'default, settled', data: SAMPLE_SCENE_DATA, options: {}, time: 3000 },
    {
      name: 'without the difficulty row',
      data: SAMPLE_SCENE_DATA,
      options: { difficulty: false },
      time: 3000,
    },
    {
      name: 'without the website row',
      data: SAMPLE_SCENE_DATA,
      options: { website: false },
      time: 3000,
    },
    { name: 'entering', data: SAMPLE_SCENE_DATA, options: {}, time: 700 },
    { name: 'wide stars and many mods', data: BUSY, options: {}, time: 3000 },
    { name: 'without the API', data: OFFLINE, options: {}, time: 3000 },
  ],
};

const MANIFESTS: Record<string, StylePackManifest> = {
  'playerCard.classic': PLAYER_CARD_CLASSIC,
  'playerCard.compact': PLAYER_CARD_COMPACT,
  'beatmapCard.classic': BEATMAP_CARD_CLASSIC,
  'beatmapCard.compact': BEATMAP_CARD_COMPACT,
};

function frameIn(manifest: StylePackManifest, state: State) {
  const theme = state.theme ?? CLASSIC_THEME;
  const values = sceneValues(state.data);
  values.set('scene.time', state.time);
  values.set('scene.length', manifest.scene!.natural);
  const params: Record<string, Value> = {};
  for (const param of manifest.params ?? []) {
    const given = state.options[param.key] ?? param.default;
    params[param.key] = param.kind === 'colour' ? themeColour(theme.accent) : (given as Value);
  }
  return frameOf(manifest, {
    values: Object.fromEntries(values),
    params,
    theme: Object.fromEntries(themeValues(theme)),
    time: state.time,
    box: { width: 1920, height: 1080 },
  });
}

describe('the frames of the built-in cards', () => {
  for (const [id, states] of Object.entries(STATES)) {
    it(`${id} in its states`, async ({ expect }) => {
      const manifest = MANIFESTS[id]!;
      const sections = states.map(
        (state) => `## ${state.name}\n${outline(frameIn(manifest, state))}`,
      );
      await expect(sections.join('\n')).toMatchFileSnapshot(`__snapshots__/cards/${id}.txt`);
    });
  }
});
