// The figure widths of the faces in core's table (`theme/font-measures.ts`) are what the shipped
// font files measure (`test-support/font-widths.ts`), to the two places the table is written to.
import { describe, expect, it } from 'vitest';
import { fontWidths } from '../../../test-support/font-widths.ts';
import { FIGURE_WIDTHS } from '../src/theme/font-measures.ts';
import type { FontId } from '../src/theme/theme.ts';

const DIGITS = [...'0123456789'];

describe('the figure widths of the faces', () => {
  const entries = Object.entries(FIGURE_WIDTHS);

  it('are given for some faces', () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  it.each(entries)('of %s are those of the font file', (key, table) => {
    const [font, weight, slant] = key.split(' ');
    const widths = fontWidths(font as FontId, Number(weight), slant === 'italic');
    const digits = DIGITS.map((digit) => widths.advance(digit));
    // `toBeCloseTo(_, 2)`: within 0.005, the most a value rounded to two places is off by.
    expect(table!.digit, 'widest digit').toBeCloseTo(Math.max(...digits), 2);
    expect(table!.average, 'average digit').toBeCloseTo(
      digits.reduce((sum, width) => sum + width, 0) / digits.length,
      2,
    );
    expect(table!.comma, 'comma').toBeCloseTo(widths.advance(','), 2);
  });
});
