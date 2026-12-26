/** The difficulty beside the star rating of a vertical video when a wider numbers font is chosen. */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { frameIn } from './set-pack-states.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

/** The looks whose rating and difficulty share a row, and where that row ends. */
const ROWS = [
  { look: 'riso', end: 408 },
  { look: 'facet', end: 378 },
] as const;

describe.each(ROWS)('the row of the star rating of $look', ({ look, end }) => {
  const id = `builtin:mapInfo.${look}-vertical`;
  const { manifest } = BUILTIN_PACKS.find((pack) => pack.manifest.id === id)!;

  it.each([
    ['jetbrains-mono', '8.88'],
    ['jetbrains-mono', '10.00'],
    ['newsreader', '8.88'],
    ['newsreader', '10.00'],
    ['outfit', '8.88'],
  ] as const)('holds a long difficulty with %s numbers and %s stars', (numbers, stars) => {
    const base = BUILTIN_THEMES[themeIdOfLook(look)];
    const theme = { ...base, fonts: { ...base.fonts, numbers } };
    const measurer = fontMeasurer(theme.fonts);
    const values = {
      'beatmap.stars.text': stars,
      'beatmap.version': 'Made Up Extremely Long Difficulty Name',
    };
    const frame = frameIn(manifest, { name: 'long', values, measurer }, theme);
    const { texts } = checkTextBoxes(frame, manifest.box, measurer);
    const rating = texts.find((text) => text.id === 'stars')!;
    const difficulty = texts.find((text) => text.id === 'difficulty')!;
    expect(difficulty.x0).toBeGreaterThan(rating.x1);
    expect(difficulty.x1).toBeLessThanOrEqual(end);
  });
});
