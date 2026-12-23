/** Where the vertical cards stand, and how large their texts come out in their own fonts. */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { shapeBounds } from '../src/style-folders/shape-bounds.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { AUTO, OFFLINE, ONLINE, cardFrame } from './card-fixtures.ts';
import { VERTICAL_LOOKS as LOOKS, written } from './vertical-fixtures.ts';

const LEAST_TEXT = 26;
/** Where what a phone covers at the bottom begins, px of the frame. */
const COVERED_FROM = 1590;
/** The ids of what a card of a beatmap stands on. */
const GROUNDS = /^(plate-fill|sheet-paper|screen|ground)$/;
/** The width of the dark edge round what stands without a plate, px. */
const EDGE = 3;

const mods = (...names: string[]) => names.map((acronym) => ({ acronym }));
/** The least between the mods, the tempo and the mapper of a beatmap card, px. */
const APART = 14;
const SPED = [{ acronym: 'DT', settings: { speed_change: 1.37 } }, ...mods('HD', 'HR', 'FL')];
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

  it.each([
    [270, 270],
    [188, 288],
    [400, 444],
    [888, 889],
  ])('keep a tempo of %i to %i and the mods with a speed large and apart', (min, max) => {
    for (const count of [3, 4]) {
      const drawn = frame('beatmapCard', {
        ...LONG,
        beatmap: { ...LONG.beatmap, bpm: { main: min, min, max } },
        play: { ...LONG.play, mods: SPED.slice(0, count) },
      });
      const small = written(drawn).filter(
        ([id, { size }]) => /^bpm$|mod-chips.*text/.test(id ?? '') && size < LEAST_TEXT,
      );
      expect(small).toEqual([]);

      const { texts } = checkTextBoxes(drawn, card('beatmapCard').box, measurer);
      const around = (ids: RegExp) => {
        const boxes = [...shapeBounds(drawn), ...texts].filter(({ id }) => ids.test(id ?? ''));
        expect(boxes.length, String(ids)).toBeGreaterThan(0);
        return {
          x0: Math.min(...boxes.map(({ x0 }) => x0)),
          y0: Math.min(...boxes.map(({ y0 }) => y0)),
          x1: Math.max(...boxes.map(({ x1 }) => x1)),
          y1: Math.max(...boxes.map(({ y1 }) => y1)),
        };
      };
      const parts = [around(/mod-chips/), around(/^bpm$/), around(/^mapped-by$|^mapper$/)];
      for (const [at, one] of parts.entries()) {
        for (const other of parts.slice(at + 1)) {
          if (one.y0 >= other.y1 || other.y0 >= one.y1) continue;
          const gap = Math.max(one.x0, other.x0) - Math.min(one.x1, other.x1);
          expect(gap, `${count} mods`).toBeGreaterThanOrEqual(APART);
        }
      }
    }
  });

  it('cut a long name of a song short, and write the name of its mapper whole', () => {
    for (const kind of ['beatmapCard', 'results'] as const) {
      const { texts } = checkTextBoxes(frame(kind, LONG), card(kind).box, measurer);
      const said = (id: string) => texts.find((text) => text.id === id)?.text;
      expect(said('title'), kind).toMatch(/^The Lantern .*…$/u);
      if (kind === 'beatmapCard') expect(said('mapper')).toBe('Quietfeather_99');
    }
  });

  it('write the board of mods under the place whole', () => {
    const { texts } = checkTextBoxes(frame('results', LONG), card('results').box, measurer);
    expect(texts.find(({ id }) => id === 'place-label')?.text).toBe('on this map · HDDT');
  });

  it('give the mapper the row of an artist there is none of', () => {
    const belowVersion = (artist: string, id: 'artist' | 'mapper') => {
      const data = { ...ONLINE, beatmap: { ...ONLINE.beatmap, artist } };
      const { texts } = checkTextBoxes(
        frame('beatmapCard', data),
        card('beatmapCard').box,
        measurer,
      );
      const top = (of: string) => texts.find((text) => text.id === of)!.y0;
      return top(id) - top('version');
    };
    expect(belowVersion('', 'mapper')).toBeCloseTo(belowVersion(ONLINE.beatmap.artist, 'artist'));
  });

  const preset = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === `builtin:${look}-vertical`)!;
  const playfieldBottom = () => {
    const track = preset.parts.tracks.video.find(
      (entry) => 'role' in entry && entry.role === 'playfield',
    )!;
    const { y, height } = ('transform' in track ? track.transform?.rect : null)!;
    return y + height;
  };

  it('leave the play in sight under the card of the beatmap', () => {
    const top = Math.min(...shapeBounds(frame('beatmapCard', LONG)).map(({ y0 }) => y0));
    expect(top).toBeGreaterThan(playfieldBottom());
  });

  it('cover with the card of the beatmap what stands under the playfield', () => {
    const tops = savedElementClips(preset.parts.tracks).flatMap(({ styleId, transform }) => {
      const place = BUILTIN_PACKS.find(({ manifest }) => manifest.id === styleId)?.manifest.place;
      const y = transform.rect?.y ?? place?.y;
      return y !== undefined && y >= playfieldBottom() && y < COVERED_FROM ? [y] : [];
    });
    expect(tops.length).toBeGreaterThan(2);
    const ground = shapeBounds(frame('beatmapCard', ONLINE)).find(({ id }) =>
      GROUNDS.test(id ?? ''),
    )!;
    expect(ground.y0).toBeLessThanOrEqual(Math.min(...tops));
    expect(ground.y1).toBeGreaterThanOrEqual(COVERED_FROM);
  });
});
