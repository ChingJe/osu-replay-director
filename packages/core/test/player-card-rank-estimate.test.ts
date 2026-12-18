/**
 * The rank of the player card is made smaller when it comes out wider than the estimate the name's
 * room was worked out from, a little more than that (`RANK_SLACK`). With each look's own numbers
 * font it must never come out that wide: a rank of every digit count and every widest digit stays
 * clearly under the limit, so it is only made smaller for a wider font.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { RANK_SLACK } from '../src/style-packs/builtin/cards/player-name.ts';
import { CHECKED_LOOKS } from './card-fixtures.ts';
import { lookFigures } from '../src/style-packs/builtin/cards/look-faces.ts';

/** `digits` of the digit `digit` written the way the rank is: after the `#`, a comma every three digits. */
function rankText(digit: string, digits: number): string {
  let text = '#';
  for (let at = 0; at < digits; at++) {
    if (at > 0 && (digits - at) % 3 === 0) text += ',';
    text += digit;
  }
  return text;
}

describe.each(CHECKED_LOOKS)('the rank of the $tokens.id player card', ({ tokens, theme }) => {
  const measurer = fontMeasurer(theme.fonts);
  const { digit, comma } = lookFigures(tokens);
  const size = tokens.sizes.rank;
  const weight = tokens.weights.numbers ?? 900;
  // The share of the size the real rank must stay under the limit by (1 px of 100).
  const MARGIN = 0.01;

  it('stays clearly under the width it may have, for every digit count and digit', () => {
    let widest = Number.NEGATIVE_INFINITY;
    for (let digits = 1; digits <= 9; digits++) {
      for (const one of '0123456789') {
        const text = rankText(one, digits);
        const real = measurer.measure({
          text,
          font: 'numbers',
          size,
          weight,
          letterSpacing: 0,
          tabular: false,
          shadowDistance: 0,
        }).width;
        // The estimate the card works from: every character a digit but the commas.
        const commas = Math.floor(Math.max(text.length - 1, 0) / 4);
        const estimate = (text.length * digit - commas * (digit - comma)) * size;
        const limit = estimate * RANK_SLACK.share + RANK_SLACK.size * size;
        widest = Math.max(widest, (real - limit) / size);
        expect(real, text).toBeLessThanOrEqual(limit - MARGIN * size);
      }
    }
    expect(widest).toBeLessThan(-MARGIN);
  });
});
