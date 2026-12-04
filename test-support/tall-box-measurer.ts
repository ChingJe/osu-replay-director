/**
 * A text measurer with the tall font box the real fonts of the cards have at worst (and the
 * system fonts of other scripts have more of): the ascent and the descent together are 1.35 of
 * the size, where the other measurers of the tests make them 1.0. A wrapped text is as high as
 * its first line's font box, so a height that is only just enough for the lines of a title at a
 * box of 1.0 is too low here; the widths are the pessimistic measurer's.
 */
import type { TextMeasurer } from '../packages/core/src/style-packs/run/text-measure.ts';
import { PESSIMISTIC_MEASURER } from './pessimistic-measurer.ts';

/** The font box as a share of the size, split as a typical font does. */
const ASCENT = 0.98;
const DESCENT = 0.37;

export const TALL_BOX_MEASURER: TextMeasurer = {
  measure: (run) => ({
    ...PESSIMISTIC_MEASURER.measure(run),
    ascent: run.size * ASCENT,
    descent: run.size * DESCENT,
  }),
};
