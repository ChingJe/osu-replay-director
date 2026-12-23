/** Where the vertical cards stand, and how large their texts come out in their own fonts. */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { shapeBounds } from '../src/style-folders/shape-bounds.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { AUTO, OFFLINE, ONLINE, cardFrame } from './card-fixtures.ts';
import { VERTICAL_LOOKS as LOOKS, written } from './vertical-fixtures.ts';

const LEAST_TEXT = 26;
/** The width of the dark edge round what stands without a plate, px. */
const EDGE = 3;

const mods = (...names: string[]) => names.map((acronym) => ({ acronym }));
const LONG: SceneData = {
  ...ONLINE,
  player: { ...ONLINE.player, name: 'Winterwhisk_144' },
  beatmap: {
    ...ONLINE.beatmap,
    title: 'The Lantern Keeper Who Walked Beyond the Northern Aurora and Back',
    artist: 'Midnight Orchestra feat. Paper Swallow and the Harbour Choir',
    version: "Quietfeather's Celestial Extravaganza of Winter",
    creator: 'Quietfeather_99',
  },
  play: {
    ...ONLINE.play,
    pp: 1234,
    maxCombo: 2841,
    score: 98_765_432,
    mods: mods('HD', 'HR', 'DT', 'FL'),
    counts: { count300: 2412, count100: 131, count50: 24, countMiss: 113 },
  },
  online: { ...ONLINE.online!, leaderboardRank: 48, leaderboardFilter: 'HDDT' },
};
const FAILED: SceneData = {
  ...ONLINE,
  play: { ...ONLINE.play, grade: 'F', failed: { atMs: 62_000, fraction: 0.4 } },
};
const PLAYS = {
  a: ONLINE,
  'a long': LONG,
  'a failed': FAILED,
  "Auto's": AUTO,
  'an offline': OFFLINE,
};

describe.each(LOOKS)('the vertical cards of %s', (look) => {
  const theme = BUILTIN_THEMES[look];
  const measurer = fontMeasurer(theme.fonts);
  const card = (kind: 'beatmapCard' | 'results') =>
    CARD_MANIFESTS.find(({ id }) => id === `builtin:${kind}.${look}-vertical`)!;
  const frame = (kind: 'beatmapCard' | 'results', data: SceneData) => {
    const manifest = card(kind);
    const { natural } = manifest.scene!;
    const time = kind === 'results' ? natural : natural / 2;
    return cardFrame(manifest, data, {}, time, theme, measurer, null, [], {
      'scene.finalTag': true,
    });
  };

  describe.each(Object.entries(PLAYS))('of %s play', (_, data) => {
    it.each(['beatmapCard', 'results'] as const)('have no text too small on the %s', (kind) => {
      const texts = written(frame(kind, data));
      expect(texts.length).toBeGreaterThan(6);
      const small = texts.filter(([, { size }]) => size < LEAST_TEXT - 0.01);
      expect(small).toEqual([]);
    });

    it.each(['beatmapCard', 'results'] as const)(
      'have the plates and the pictures of the %s in the middle',
      (kind) => {
        const shapes = shapeBounds(frame(kind, data)).filter(({ id }) => id !== 'veil');
        expect(shapes.length).toBeGreaterThan(3);
        const outside = shapes.filter(({ x0, x1 }) => x0 < 192 - EDGE || x1 > 888 + EDGE);
        expect(outside).toEqual([]);
      },
    );
  });

  it('cut a long name of a song short, and write the name of its mapper whole', () => {
    for (const kind of ['beatmapCard', 'results'] as const) {
      const { texts } = checkTextBoxes(frame(kind, LONG), card(kind).box, measurer);
      const said = (id: string) => texts.find((text) => text.id === id)?.text;
      expect(said('title'), kind).toMatch(/^The Lantern .*…$/u);
      if (kind === 'beatmapCard') expect(said('mapper')).toBe('Quietfeather_99');
    }
  });

  it('leave the play in sight under the card of the beatmap', () => {
    const preset = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === `builtin:${look}-vertical`)!;
    const track = preset.parts.tracks.video.find(
      (entry) => 'role' in entry && entry.role === 'playfield',
    )!;
    const { y, height } = ('transform' in track ? track.transform?.rect : null)!;
    const top = Math.min(...shapeBounds(frame('beatmapCard', LONG)).map(({ y0 }) => y0));
    expect(top).toBeGreaterThan(y + height);
  });
});
