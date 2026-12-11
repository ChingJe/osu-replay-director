/**
 * The text box checks of the built-in looks drawn from the real cases: every card, HUD pack and
 * thumbnail style in each case, its texts measured by the measurer that knows the widths of the
 * shipped fonts (in the fonts of the look's own theme).
 */
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { Checked } from '../../../test-support/look-allowlist.ts';
import type { VarietyCase } from '../../../test-support/variety-case.ts';
import { lookCases } from './look-cases.ts';
import type { LookCase } from './look-cases.ts';
import { varietyStates } from './variety-look-states.ts';

/** The frames of every look in every case of `cases`. */
export function varietyLookCases(cases: readonly VarietyCase[]): LookCase[] {
  return lookCases(undefined, undefined, varietyStates(cases));
}

/** What the checker says of each frame of `found`, at the first moment of each. */
export function checkVariety(found: readonly LookCase[]): Checked[] {
  return found.map((one) => {
    const { fonts } = one.request.theme;
    const measuring = fontMeasurer(fonts);
    return {
      pack: one.pack,
      where: one.where,
      tier: one.tier,
      measurer: 'font-widths',
      report: checkTextBoxes(one.frame(measuring, one.moments[0]!), one.box, measuring, fonts),
    };
  });
}
