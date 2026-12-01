/**
 * The long texts of the cards: a title, a version or an artist that is too wide for its place
 * shrinks to the floor and then ends with an ellipsis, in every look of the beatmap card, the
 * results card and the player card; a name (the player's, the mapper's) of the length osu!
 * allows is never cut.
 */
import { describe, expect, it } from 'vitest';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { ONE_LINE_FLOOR } from '../src/style-packs/builtin/shared.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import { CHECKED_LOOKS, OFFLINE, ONLINE, cardFrame, placed } from './card-fixtures.ts';

/** A title of the 80 characters osu! allows (the most a title has), and as wide as it gets. */
const LONG_TITLE =
  'Lorem Ipsum Dolor Sit Amet Consectetur Adipiscing Elit Sed Do Eiusmod Tempor Inc';
const LONG_CJK =
  '長い曲名のテストとしてとても長い日本語の文章をここに書いてみましたがまだ終わりません、これは八十文字になるまで続きます。続けます。続けます';
const NAME = 'FifteenCharName';

function dataWith(title: string, offline: boolean): SceneData {
  // The player card shows the beatmap's names (the now-playing row) when it has no website data.
  const base = offline ? OFFLINE : ONLINE;
  const website = base.online;
  return {
    ...base,
    player: { ...base.player, name: NAME },
    beatmap: {
      ...base.beatmap,
      title,
      artist: title,
      version: title.slice(0, 40),
      creator: NAME,
    },
    online:
      website === null
        ? null
        : {
            ...website,
            topPlays: website.topPlays.map((score) => ({
              ...score,
              beatmap: { ...score.beatmap!, title, artist: title },
            })),
            topPlayIndex: null,
          },
  };
}

/** The ids of the texts that are cut, by the kind of the card. */
const CUT: Readonly<Record<string, readonly string[]>> = {
  beatmapCard: ['title', 'artist', 'version'],
  results: ['title', 'version', 'artist', 'row-title'],
  playerCard: ['np-title', 'np-version', 'np-artist'],
};
/** The ids of the names. */
const NAMES: Readonly<Record<string, readonly string[]>> = {
  beatmapCard: ['creator'],
  results: ['player-name'],
  playerCard: ['off-name'],
};

const MEASURERS: readonly [string, TextMeasurer][] = [
  ['fixed-width', MEASURER],
  ['pessimistic', PESSIMISTIC_MEASURER],
];

describe('the long texts of the cards', () => {
  for (const manifest of CARD_MANIFESTS) {
    const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
    for (const [measurerName, measurer] of MEASURERS) {
      for (const [what, title] of [
        ['a Latin title', LONG_TITLE],
        ['a CJK title', LONG_CJK],
      ] as const) {
        it(`${manifest.id}: with ${what} (${measurerName}) end with an ellipsis, names are whole`, () => {
          const frame = cardFrame(
            manifest,
            dataWith(title, manifest.type === 'playerCard'),
            {},
            manifest.scene!.settle!,
            theme,
            measurer,
          );
          const texts = placed(frame).filter((entry) => entry.node.type === 'text');
          const found = (id: string): TextFrame[] =>
            texts.filter((entry) => entry.node.id === id).map((entry) => entry.node as TextFrame);
          for (const id of CUT[manifest.type] ?? []) {
            const shown = found(id);
            expect(shown.length, `${id} is drawn`).toBeGreaterThan(0);
            for (const text of shown) {
              expect(text.text, id).toMatch(/…$/);
              expect(text.shrink, id).toBeGreaterThanOrEqual(ONE_LINE_FLOOR - 1e-9);
              expect(text.shrink, id).toBeLessThan(1);
              expect(text.textWidth, id).toBeGreaterThan(0);
            }
          }
          for (const id of NAMES[manifest.type] ?? []) {
            for (const text of found(id)) {
              expect(text.text, id).toBe(NAME);
            }
          }
        });
      }
    }
  }

  it('shows an ordinary title whole, as before', () => {
    for (const manifest of CARD_MANIFESTS) {
      const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
      const frame = cardFrame(manifest, ONLINE, {}, manifest.scene!.settle!, theme);
      for (const entry of placed(frame)) {
        if (entry.node.type === 'text') expect(entry.node.text, manifest.id).not.toMatch(/…$/);
      }
    }
  });
});
