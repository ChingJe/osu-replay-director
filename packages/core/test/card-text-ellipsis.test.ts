/**
 * The long texts of the cards: a title, a version or an artist that is too wide for its place
 * shrinks to the floor and then ends with an ellipsis, in every look of the beatmap card, the
 * results card and the player card; a name (the player's, the mapper's) of the length osu!
 * allows is never cut.
 */
import { describe, expect, it } from 'vitest';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { TALL_BOX_MEASURER } from '../../../test-support/tall-box-measurer.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { ONE_LINE_FLOOR } from '../src/style-packs/builtin/shared.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import { CHECKED_LOOKS, OFFLINE, ONLINE, cardFrame, placed } from './card-fixtures.ts';
import type { Placed } from './card-fixtures.ts';

/** A title of the 80 characters osu! allows (the most a title has), and as wide as it gets. */
const LONG_TITLE =
  'Lorem Ipsum Dolor Sit Amet Consectetur Adipiscing Elit Sed Do Eiusmod Tempor Inc';
const LONG_CJK =
  '長い曲名のテストとしてとても長い日本語の文章をここに書いてみましたがまだ終わりません、これは八十文字になるまで続きます。続けます。続けます';
/** The longest name osu! allows (15 characters), and as wide as it gets. */
const NAME = 'W'.repeat(15);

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
      version: title,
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

/**
 * What each card shows in each of its states: the ids of the texts that are cut, of the names
 * that never are, and of the texts of a row that stands on one baseline. The player card has
 * its names (and the now-playing row) in different states.
 */
const STATES: Readonly<
  Record<
    string,
    readonly {
      readonly offline: boolean;
      readonly cut: readonly string[];
      readonly names: readonly string[];
      readonly rows: readonly (readonly string[])[];
    }[]
  >
> = {
  beatmapCard: [
    {
      offline: false,
      // The title wraps instead (`beatmap-card-banner.test.ts`).
      cut: ['artist', 'version'],
      names: ['creator'],
      rows: [['version', 'mapped-by', 'creator']],
    },
  ],
  results: [
    {
      offline: false,
      // The title wraps instead (`results-header.test.ts`). The artist has 860 px, which the
      // fixed-width font does not fill with 80 characters.
      cut: ['version', 'row-title'],
      names: ['player-name', 'creator'],
      rows: [['version', 'mapped-by', 'creator']],
    },
  ],
  playerCard: [
    { offline: false, cut: [], names: ['name'], rows: [] },
    {
      offline: true,
      cut: ['np-title', 'np-version', 'np-artist'],
      names: ['off-name'],
      rows: [['now-playing', 'np-title', 'np-version', 'np-artist']],
    },
  ],
};

/** Where the baseline of a drawn text is, in the frame's pixels. */
function baselineOf(entry: Placed): number {
  const text = entry.node as TextFrame;
  switch (text.valign) {
    case 'top':
      return entry.y + text.ascent;
    case 'middle':
      return entry.y - (text.ascent + text.descent) / 2 + text.ascent;
    case 'bottom':
      return entry.y - text.descent;
    case 'baseline':
      return entry.y;
  }
}

const MEASURERS: readonly [string, TextMeasurer][] = [
  ['fixed-width', MEASURER],
  ['pessimistic', PESSIMISTIC_MEASURER],
  ['tall font box', TALL_BOX_MEASURER],
];

describe('the long texts of the cards', () => {
  for (const manifest of CARD_MANIFESTS) {
    const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
    for (const [measurerName, measurer] of MEASURERS) {
      for (const state of STATES[manifest.type] ?? []) {
        const where = `${manifest.id} (${state.offline ? 'offline' : 'online'}, ${measurerName})`;
        for (const [what, title] of [
          ['a Latin title', LONG_TITLE],
          ['a CJK title', LONG_CJK],
        ] as const) {
          it(`${where}: with ${what} end with an ellipsis, names are whole`, () => {
            const frame = cardFrame(
              manifest,
              dataWith(title, state.offline),
              {},
              manifest.scene!.settle!,
              theme,
              measurer,
            );
            const texts = placed(frame).filter((entry) => entry.node.type === 'text');
            const found = (id: string): TextFrame[] =>
              texts.filter((entry) => entry.node.id === id).map((entry) => entry.node as TextFrame);
            for (const id of state.cut) {
              const shown = found(id);
              expect(shown.length, `${id} is drawn`).toBeGreaterThan(0);
              for (const text of shown) {
                expect(text.text, id).toMatch(/…$/);
                expect(text.shrink, id).toBeGreaterThanOrEqual(ONE_LINE_FLOOR - 1e-9);
                expect(text.shrink, id).toBeLessThan(1);
                expect(text.textWidth, id).toBeGreaterThan(0);
              }
            }
            for (const id of state.names) {
              const shown = found(id);
              expect(shown.length, `${id} is drawn`).toBeGreaterThan(0);
              for (const text of shown) expect(text.text, id).toBe(NAME);
            }
          });
        }

        it(`${where}: the texts of a row stand on one baseline`, () => {
          const frame = cardFrame(
            manifest,
            dataWith(LONG_TITLE, state.offline),
            {},
            manifest.scene!.settle!,
            theme,
            measurer,
          );
          const texts = placed(frame).filter((entry) => entry.node.type === 'text');
          for (const row of state.rows) {
            const members = row.map((id) => {
              const found = texts.filter((entry) => entry.node.id === id);
              expect(found.length, `${id} is drawn`).toBe(1);
              return found[0]!;
            });
            const baselines = members.map(baselineOf);
            expect(
              Math.max(...baselines) - Math.min(...baselines),
              `${row.join(' ')}: ${baselines.join(' ')}`,
            ).toBeLessThanOrEqual(0.5);
            // A row of texts that all fit would pass whatever their alignment.
            expect(
              members.some((entry) => (entry.node as TextFrame).shrink < 1),
              `${row.join(' ')} has a shrunk text`,
            ).toBe(true);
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
