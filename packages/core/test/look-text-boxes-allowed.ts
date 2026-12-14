/**
 * What the text box checks (`look-text-boxes.test.ts`) find in the built-in styles today and
 * let pass. Each entry is one pack and says where it applies: with which measurer (the
 * fixed-width font of the frame tests, or the pessimistic one) and in which tier of states (the
 * ordinary ones, or the extreme data set), so that a problem let pass with extreme data cannot hide
 * one with ordinary data, or one with the wide widths one with the plain widths. Every
 * measurer and tier an entry names must still find the problem, or the entry is stale and the test
 * fails: fixing a problem deletes its entry, and the list only ever gets shorter. Each has the
 * reason it is let pass. (A few are limits of the checker, and say so.)
 */
import { allow } from '../../../test-support/look-allowlist.ts';
import type { Allowed } from '../../../test-support/look-allowlist.ts';

/** For a long text that is squeezed to fit its box. */
const SQUEEZED_TO_FIT =
  'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).';

/** For a name, which is never cut and has no least size: it is made smaller to fit its room. */
const NAME_SHRUNK_TO_FIT =
  'A name is a username, never cut and with no least size: when it is wider than the room the rank or the mods leave it (the wide measurer draws every letter as wide as a W) it is made smaller, evenly in width and height, below the least size a title is shrunk to.';

const SCORE_RUNS_IN =
  'A score of ten digits (an extreme one) is wider than the room the bar leaves it beside the map; the bar does not give way to it. An ordinary score fits.';

const LABEL_RUNS_IN =
  'The wide measurer draws the label with wide letters and a four-digit pp is as wide as the box allows; the label and the value share a baseline and touch. The values of ordinary plays do not.';

const COMBO_RUNS_IN =
  'With the beatmap’s highest combo after it, the combo and its maximum fill the row: on an ordinary play the wide measurer runs them into the label (a wide font in real use can too), and five digits of each are wider than the box. The row does not shrink to fit: a defect of the style, which preview data without the highest combo hid.';

export const ALLOWED: readonly Allowed[] = [
  ...['avatar', 'card'].map((look): Allowed => ({
    pack: `builtin:leaderboard.${look}`,
    rule: 'squashed',
    a: 'value',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason:
      'A score of ten digits is drawn at about a third of the room of the row, so that a name of the widest letters has room beside it. The pessimistic measurer draws the thousands separators as wide as digits, so the score is wider than the shipped fonts make it, and the squeeze is under the least a text is shrunk to there; with the real fonts it is above it.',
  })),
  {
    pack: 'builtin:mapInfo.broadcast',
    rule: 'same-row',
    a: 'map',
    b: 'score',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: SCORE_RUNS_IN,
  },
  {
    pack: 'builtin:pp.box',
    rule: 'same-row',
    a: 'label',
    b: 'value',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: LABEL_RUNS_IN,
  },
  // The info box combo writes the beatmap's highest combo after the combo (`412 / 1,548x`), which
  // the states have had since they came to carry `beatmap.maxCombo`.
  {
    pack: 'builtin:combo.box',
    rule: 'same-row',
    a: 'label',
    b: 'value',
    measurers: ['pessimistic'],
    tiers: ['ordinary', 'extreme'],
    reason: COMBO_RUNS_IN,
  },
  {
    pack: 'builtin:combo.box',
    rule: 'same-row',
    a: 'label',
    b: 'value',
    measurers: ['fixed-width'],
    tiers: ['extreme'],
    reason: COMBO_RUNS_IN,
  },
  ...(['outside-pack', 'outside-backing'] as const).map((rule): Allowed => ({
    pack: 'builtin:combo.box',
    rule,
    a: 'value',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: COMBO_RUNS_IN,
  })),
  {
    pack: 'builtin:thumbnail.arc',
    rule: 'squashed',
    a: 'grade',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason:
      'The two letters of a perfect play (SS) are 0.549 of the size of one letter in the pessimistic widths, a hair under the least squeeze. With the real fonts it is above 0.55 (the real-font and real-data checks find nothing), and the look draws the two letters as it always did.',
  },
  ...allow('builtin:playerCard', ['hairline'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['pessimistic'],
    tiers: ['ordinary'],
    reason: NAME_SHRUNK_TO_FIT,
  }),
  ...allow('builtin:playerCard', ['hairline'], {
    rule: 'squashed',
    a: 'off-name',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: NAME_SHRUNK_TO_FIT,
  }),
  ...allow('builtin:beatmapCard', ['arcade'], {
    rule: 'outside-backing',
    a: 'facts-ranked-1',
    measurers: ['pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'Measured with wide letters the facts row is drawn smaller to the width of the panel and its last word reaches the slanted corner of the strip by 2 px; in the real fonts the row ends well inside it.',
  }),
  ...allow('builtin:keys', ['block'], {
    rule: 'outside-backing',
    a: 'speed-1',
    measurers: ['pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason: 'The BPM label is wider than its block when measured wide.',
  }),
  ...allow('builtin:keys', ['block'], {
    rule: 'outside-backing',
    a: 'speed-2',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'The BPM label is wider than its block when measured wide.',
  }),
  ...allow('builtin:playerInfo', ['block'], {
    rule: 'squashed',
    a: 'global-rank-number',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: SQUEEZED_TO_FIT,
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block'], {
    rule: 'outside-pack',
    a: 'score',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A ten-digit score leaves the card on the right.',
  }),
  ...allow('builtin:results', ['block'], {
    rule: 'squashed',
    a: 'pp-fc',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason:
      'A five-digit pp and its full-combo pp do not both fit the column beside the label; the full-combo one is shrunk to end at the card margin.',
  }),
  ...allow('builtin:results', ['hairline'], {
    rule: 'same-row',
    a: 'best-title',
    b: 'best-this',
    measurers: ['pessimistic'],
    tiers: ['ordinary'],
    reason:
      'The title of the best scores and the label of this play run into each other in the heading row.',
  }),
  ...allow('builtin:thumbnail', ['hairline'], {
    rule: 'same-row',
    a: 'grade',
    b: 'caption-plain',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'The grade runs into the caption beside it when the caption is a long mod list.',
  }),
  ...allow('builtin:thumbnail', ['hairline'], {
    rule: 'same-row',
    a: 'grade',
    b: 'caption-plain',
    measurers: ['fixed-width'],
    tiers: ['extreme'],
    reason:
      'The grade runs into the caption beside it when the caption is a long mod list (a speed mod with a rate of its own writes the rate after it).',
  }),
  ...allow('builtin:thumbnail', ['hairline'], {
    rule: 'same-row',
    a: 'grade',
    b: 'caption-accent',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason:
      'The grade runs into the caption beside it when the caption is a long mod list (a speed mod with a rate of its own writes the rate after it).',
  }),
  ...allow('builtin:thumbnail', ['arc', 'hairline'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: SQUEEZED_TO_FIT,
  }),
  ...allow('builtin:thumbnail', ['arcade'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason: SQUEEZED_TO_FIT,
  }),
  ...allow('builtin:thumbnail', ['block'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason: SQUEEZED_TO_FIT,
  }),
  ...allow('builtin:thumbnail', ['arc', 'hairline'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['pessimistic'],
    tiers: ['ordinary'],
    reason: SQUEEZED_TO_FIT,
  }),
];
