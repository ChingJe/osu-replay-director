/**
 * Every frame the text box checks look at: each card of the built-in looks, each pack of the
 * built-in sets of styles and each built-in thumbnail style, in all its states (the extreme data
 * set among them), measured with the fixed-width font of the frame tests and with a pessimistic
 * one, and what the checker says of each.
 */
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { Checked } from '../../../test-support/look-allowlist.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { lookCases } from './look-cases.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';

const MEASURERS: readonly (readonly [Checked['measurer'], TextMeasurer])[] = [
  ['fixed-width', MEASURER],
  ['pessimistic', PESSIMISTIC_MEASURER],
];

/** Every frame of every surface, checked with every measurer. */
export function checkAll(
  adapt?: (theme: ComponentTheme) => ComponentTheme,
  measurers: readonly (readonly [Checked['measurer'], TextMeasurer])[] = MEASURERS,
): Checked[] {
  const cases = lookCases(adapt);
  return measurers.flatMap(([measurer, measuring]) =>
    cases.map((found) => ({
      pack: found.pack,
      where: found.where,
      tier: found.tier,
      measurer,
      report: checkTextBoxes(found.frame(measuring, found.moments[0]!), found.box),
    })),
  );
}
