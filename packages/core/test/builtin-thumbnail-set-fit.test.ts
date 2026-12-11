/**
 * What the thumbnail styles of the sets keep in their room whatever the data is: a long
 * difficulty name stays between the combo and the BPM, a pp with more digits than a ranked play
 * has stays clear of the star rating, and the mods row holds at most six badges, the last one
 * saying how many more there are. Each is measured with the fixed-width font of the frame tests
 * and with the pessimistic one (wide letters and digits).
 */
import { describe, expect, it } from 'vitest';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { ONE_LINE_FLOOR } from '../src/style-packs/builtin/shared.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { TextBox } from '../../../test-support/frame-text-boxes.ts';
import {
  THUMBNAIL_ARC,
  THUMBNAIL_ARCADE,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
} from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import { WEBSITE_VALUES, played } from './thumbnail-states.ts';

const SETS: readonly StylePackManifest[] = [
  THUMBNAIL_ARC,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
  THUMBNAIL_ARCADE,
];
const MEASURERS: readonly (readonly [string, TextMeasurer])[] = [
  ['fixed-width', MEASURER],
  ['pessimistic', PESSIMISTIC_MEASURER],
];
const PACK = { width: 1280, height: 720 };

/** The text boxes of a thumbnail drawn for `values`. */
function boxes(
  set: StylePackManifest,
  measurer: TextMeasurer,
  values: Record<string, string>,
  misses = 0,
): readonly TextBox[] {
  const frame = thumbnailFrame(set, {}, played(misses, 0, values), {}, {}, measurer);
  return checkTextBoxes(frame, PACK).texts;
}

const boxOf = (texts: readonly TextBox[], id: string): TextBox => {
  const box = texts.find((text) => text.id === id);
  expect(box, id).toBeDefined();
  return box!;
};

describe('the difficulty label of the sets', () => {
  // 32 mixed characters at 32 px are wider than the 520 px between the combo and the BPM.
  const LONG_NAME = 'Marathon Of The Endless Night EX';
  const WIDE_NAME = 'W'.repeat(80);

  for (const set of SETS) {
    for (const [name, measurer] of MEASURERS) {
      it(`${set.id} (${name}): a long name is shrunk to stay between the combo and the BPM`, () => {
        const texts = boxes(set, measurer, {
          ...WEBSITE_VALUES,
          diff: LONG_NAME,
          combo: '12345',
          maxcombo: '12345',
        });
        const diff = boxOf(texts, 'diff-text');
        expect(diff.shrink).toBeLessThan(1);
        expect(diff.x0).toBeGreaterThan(boxOf(texts, 'combo-text').x1);
        expect(diff.x1).toBeLessThan(boxOf(texts, 'bpm-text').x0);
        expect(diff.x1 - diff.x0).toBeLessThanOrEqual(520 - 2 * 20);
      });

      it(`${set.id} (${name}): a name of 80 wide letters is shrunk to its least and ends with an ellipsis`, () => {
        const diff = boxOf(
          boxes(set, measurer, { ...WEBSITE_VALUES, diff: WIDE_NAME }),
          'diff-text',
        );
        expect(diff.text).toMatch(/^W+…$/);
        expect(diff.text.length).toBeLessThan(WIDE_NAME.length);
        // Cut where the next letter would not fit at the floor: a little above it, never below.
        expect(diff.shrink).toBeGreaterThanOrEqual(ONE_LINE_FLOOR - 1e-9);
        expect(diff.shrink).toBeLessThan(ONE_LINE_FLOOR + 0.15);
        expect(diff.x1 - diff.x0).toBeLessThanOrEqual(520 - 2 * 20);
      });

      it(`${set.id} (${name}): a name is shrunk whole until its floor, and cut only beyond it`, () => {
        let cut = false;
        let shrunkWhole = false;
        for (let length = 4; length <= 80; length += 2) {
          const text = 'Wide Name '.repeat(10).slice(0, length).trim();
          const diff = boxOf(boxes(set, measurer, { ...WEBSITE_VALUES, diff: text }), 'diff-text');
          expect(diff.shrink).toBeGreaterThanOrEqual(ONE_LINE_FLOOR - 1e-9);
          if (diff.text.endsWith('…') && diff.text.length < text.length) cut = true;
          else {
            // Some looks write the name in capitals.
            expect(diff.text.toLowerCase(), `${length}`).toBe(text.toLowerCase());
            expect(cut, `${length} is whole after a shorter one was cut`).toBe(false);
            if (diff.shrink < 1) shrunkWhole = true;
          }
        }
        expect(shrunkWhole).toBe(true);
        expect(cut).toBe(true);
      });

      it(`${set.id} (${name}): a short name is drawn at full size, as before`, () => {
        expect(boxOf(boxes(set, measurer, WEBSITE_VALUES), 'diff-text').shrink).toBe(1);
      });
    }
  }
});

describe('the pp of the sets', () => {
  const FIVE_DIGITS = { ...WEBSITE_VALUES, pp: '12345', fcpp: '23456' };

  for (const set of SETS) {
    for (const [name, measurer] of MEASURERS) {
      it(`${set.id} (${name}): a pp of five digits is shrunk to stay clear of the stars`, () => {
        // The pessimistic font sets a rating of two digits wider than the room kept for one.
        const stars = name === 'pessimistic' ? '9.99' : '12.34';
        const texts = boxes(set, measurer, { ...FIVE_DIGITS, stars }, 3);
        const pp = boxOf(texts, 'pp-text');
        // The fixed-width font is narrow enough for five digits to fit as they are.
        if (name === 'pessimistic') expect(pp.shrink).toBeLessThan(1);
        expect(pp.x0).toBeGreaterThan(boxOf(texts, 'stars-value').x1);
        const fc = boxOf(texts, 'pp-fc');
        expect(fc.x0).toBeGreaterThan(boxOf(texts, 'stars-value').x1);
      });

      it(`${set.id} (${name}): the pp of an ordinary play is drawn at full size, as before`, () => {
        const texts = boxes(set, measurer, WEBSITE_VALUES, 3);
        expect(boxOf(texts, 'pp-text').shrink).toBe(1);
        expect(boxOf(texts, 'pp-fc').shrink).toBe(1);
      });
    }
  }
});

describe('the mods row of the sets', () => {
  const MODS = ['HD', 'DT', 'HR', 'FL', 'SD', 'TD', 'SO', 'EZ'];
  const modTexts = (set: StylePackManifest, count: number, measurer: TextMeasurer): TextBox[] =>
    boxes(set, measurer, { ...WEBSITE_VALUES, mods: MODS.slice(0, count).join('') }).filter(
      (text) => text.id === 'mod-text' || text.id === 'mod-badge-text',
    );

  for (const set of SETS) {
    for (const [name, measurer] of MEASURERS) {
      it(`${set.id} (${name}): six mods or fewer are all shown`, () => {
        for (const count of [1, 2, 6]) {
          expect(modTexts(set, count, measurer).map((text) => text.text)).toEqual(
            MODS.slice(0, count),
          );
        }
      });

      it(`${set.id} (${name}): more than six mods give five badges and a plate for the rest`, () => {
        for (const count of [7, 8]) {
          const texts = modTexts(set, count, measurer);
          expect(texts.map((text) => text.text)).toEqual([...MODS.slice(0, 5), `+${count - 5}`]);
          expect(Math.max(...texts.map((text) => text.x1))).toBeLessThanOrEqual(1238);
        }
      });
    }
  }
});
