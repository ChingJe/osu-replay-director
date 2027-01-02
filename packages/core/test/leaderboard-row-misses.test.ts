/**
 * The misses of the leaderboard rows with a picture stay clear of the accuracy and the combo in
 * every font, and keep their size in the look's own font up to four digits.
 */
import { describe, expect, it } from 'vitest';
import { FONT_IDS } from '../src/theme/theme.ts';
import type { FrameNode, GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { find, setDrawing, state } from './set-pack-draw.ts';
import { CHECKED_SETS } from './set-pack-states.ts';

const PICTURED = new Set(['plain', 'blocks', 'cut']);

/** Measures tabular digits as zeros, as the renderer does (see `pack-text.ts`). */
function tabular(measurer: TextMeasurer): TextMeasurer {
  return {
    ...measurer,
    measure: (run) =>
      measurer.measure(
        run.tabular === true && (run.wrapWidth ?? 0) <= 0
          ? { ...run, text: run.text.replace(/[0-9]/g, '0') }
          : run,
      ),
  };
}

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
  it('keep the misses clear of the combo and the accuracy', () => {
    const { draw } = setDrawing(tokens);
    for (const font of [null, ...FONT_IDS]) {
      const fonts = font === null ? own.fonts : { ...own.fonts, numbers: font };
      for (const misses of [1, 99, 999, 9_999, 10_000, 99_999, 999_999]) {
        for (const accuracy of ['100.00', '99.99']) {
          const rowOf = (measurer: TextMeasurer): FrameNode => {
            const frame = draw(
              'leaderboard',
              state('normal', {
                measurer,
                values: { 'leaderboard.rows': [rowAt(misses, accuracy)] },
              }),
            );
            return (find<GroupFrame>(frame, 'rows')!.children as FrameNode[])[0]!;
          };
          const boxes = (row: FrameNode, measurer: TextMeasurer | null) => {
            const { texts } = checkTextBoxes([row], { width: 400, height: 100 }, measurer, fonts);
            return (id: string) => texts.find((text) => text.id === id)!;
          };
          const what = `${tokens.id} ${fonts.numbers}, ${misses} misses, ${accuracy}%`;
          const box = boxes(rowOf(fontMeasurer(fonts)), null);
          expect(box('misses').text, what).toBe(String(misses));
          expect(box('accuracy').x0 - box('misses').x1, what).toBeGreaterThanOrEqual(1);
          // The combo and the misses as the renderer measures them: their digits as zeros.
          const measurer = tabular(fontMeasurer(fonts));
          const row = rowOf(measurer);
          const drawn = boxes(row, measurer);
          const clear = misses < 10_000 ? 0.25 : 1;
          expect(drawn('misses').x0 - drawn('combo').x1, what).toBeGreaterThanOrEqual(clear);
          if (font === null && misses < 10_000) {
            expect(find<TextFrame>([row], 'misses')!.shrink, what).toBe(1);
          }
        }
      }
    }
  });
});
