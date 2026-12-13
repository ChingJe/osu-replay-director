/**
 * The row of figures under the difficulty graph of the results card (the other layout, and the
 * failed play's version of it): in every look, in each of the shipped fonts for all three roles
 * and with the widest contents, it ends within the width it has, and when it is made smaller for
 * that, it is made smaller as a whole from its left end.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { FONT_IDS } from '../src/theme/theme.ts';
import { lookCases } from './look-cases.ts';

const LOOKS = ['arc', 'block', 'hairline', 'arcade'] as const;
/** Where the row starts and the room it has, in the card's pixels. */
const LEFT = 80;
const ROOM = 680;
/** Whole-pixel quantisation of the drawn boxes. */
const SLACK = 1;

describe('the row of figures of the results card with the difficulty graph', () => {
  for (const look of LOOKS) {
    it(`stays within its room in the ${look} look, in every shipped font`, () => {
      let rows = 0;
      let squeezed = 0;
      for (const font of FONT_IDS) {
        const cases = lookCases((own) => ({
          ...own,
          fonts: { display: font, body: font, numbers: font },
          text: { ...own.text, uppercaseLabels: true },
        })).filter((one) => one.pack === `builtin:results.${look}`);
        expect(cases.length).toBeGreaterThan(0);
        for (const one of cases) {
          const fonts = one.request.theme.fonts;
          const measuring = fontMeasurer(fonts);
          const frame = one.frame(measuring, one.moments[0]!);
          const report = checkTextBoxes(frame, one.box, measuring, fonts);
          const figures = report.texts.filter((box) => box.id?.startsWith('figures-') === true);
          if (figures.length === 0) continue;
          rows += 1;
          const end = Math.max(...figures.map((box) => box.x1));
          if (end < LEFT + ROOM - 40) continue;
          squeezed += 1;
          expect(
            end,
            `${look} ${font} ${one.where}: the row ends at ${end}, its room ends at ${LEFT + ROOM}`,
          ).toBeLessThanOrEqual(LEFT + ROOM + SLACK);
          expect(Math.min(...figures.map((box) => box.x0))).toBeGreaterThanOrEqual(LEFT - SLACK);
        }
      }
      expect(rows).toBeGreaterThan(10);
      expect(squeezed).toBeGreaterThan(0);
    }, 300_000);
  }
});
