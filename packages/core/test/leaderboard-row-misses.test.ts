/**
 * The misses of a leaderboard row whose rows have a picture (Arc, Block, Facet) stay clear of the
 * accuracy on their right in every shipped font and of the combo on their left in the look's own,
 * also with a perfect accuracy beside them or five digits of misses.
 */
import { describe, expect, it } from 'vitest';
import { FONT_IDS } from '../src/theme/theme.ts';
import type { FrameNode, GroupFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { find, setDrawing, state } from './set-pack-draw.ts';
import { CHECKED_SETS } from './set-pack-states.ts';

const PICTURED = new Set(['plain', 'blocks', 'cut']);

function rowAt(misses: number, accuracy: string): Item {
  return {
    rank: 1,
    'rank.text': '1',
    name: 'Alder',
    avatar: null,
    pp: 702,
    score: 99_999_999,
    'score.total': 99_999_999,
    accuracy: Number(accuracy) / 100,
    'combo.max': 12_345,
    'count.miss': misses,
    mods: 'HDDT',
    grade: 'S',
    'grade.colour': colourOfHex('#f1c94a')!,
    'accuracy.text': accuracy,
    live: false,
  };
}

describe.each(
  CHECKED_SETS.filter(({ tokens }) => PICTURED.has(tokens.leaderboard.shape.kind)).map(
    (set) => [set.tokens.id, set] as const,
  ),
)('the leaderboard rows of %s', (_, { tokens, theme: own }) => {
  it('keep the misses 1 px clear of the combo and the accuracy', () => {
    const { draw } = setDrawing(tokens);
    for (const font of [null, ...FONT_IDS]) {
      const fonts = font === null ? own.fonts : { ...own.fonts, numbers: font };
      for (const misses of [1, 99, 999, 9_999, 10_000, 99_999, 999_999]) {
        for (const accuracy of ['100.00', '99.99']) {
          const frame = draw(
            'leaderboard',
            state('normal', {
              measurer: fontMeasurer(fonts),
              values: { 'leaderboard.rows': [rowAt(misses, accuracy)] },
            }),
          );
          const row = (find<GroupFrame>(frame, 'rows')!.children as FrameNode[])[0]!;
          const { texts } = checkTextBoxes([row], { width: 400, height: 100 }, null, fonts);
          const box = (id: string) => texts.find((text) => text.id === id)!;
          const what = `${fonts.numbers}, ${misses} misses, ${accuracy}%`;
          expect(box('misses').text, what).toBe(String(misses));
          expect(box('accuracy').x0 - box('misses').x1, what).toBeGreaterThanOrEqual(1);
          // Up to four digits the combo makes room by a step per digit of the look's own font.
          if (font === null || misses >= 10_000) {
            expect(box('misses').x0 - box('combo').x1, what).toBeGreaterThanOrEqual(1);
          }
        }
      }
    }
  });
});
