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

/** For the mods of a row of an extreme combination (eight mods, sixteen characters), which are written whole. */
const MODS_SHRUNK_TO_FIT =
  'A combination of eight mods (sixteen characters) is written whole, shrunk to the room of its plate: cutting it would write another combination. The shrink is the price of an extreme combination; the ordinary ones are not squashed.';

/** For a name, which is never cut and has no least size: it is made smaller to fit its room. */
const NAME_SHRUNK_TO_FIT =
  'A name is a username, never cut and with no least size: when it is wider than the room the rank or the mods leave it (the wide measurer draws every letter as wide as a W) it is made smaller, evenly in width and height, below the least size a title is shrunk to.';

/** For the standalone styles of the Showcase, whose rows were not checked before the extreme data reached them. */
const VALUE_RUNS_IN =
  'The value column of the row is as wide as ten digits ask for (an extreme score, or a score the wide measurer draws with wide digits) and the text beside it is not shortened to leave it room: with an ordinary score the row has none of this. It needs the name and the grade to give way to the value, or the value to be shortened.';

const STATS_RUN_INTO_ACCURACY =
  'Eight mods written out with the combo are wider than the row leaves them (the wide measurer draws every letter as wide as a W) and reach the accuracy at the right of the row; an ordinary combination fits.';

const SCORE_RUNS_IN =
  'A score of ten digits (an extreme one) is wider than the room the bar leaves it beside the map; the bar does not give way to it. An ordinary score fits.';

const LABEL_RUNS_IN =
  'The wide measurer draws the label with wide letters and a four-digit pp is as wide as the box allows; the label and the value share a baseline and touch. The values of ordinary plays do not.';

const CARD_NAME_OUT_OF_PLATE =
  'The rows of the Showcase cards stand on a plate that is as wide as the name of an ordinary player; a name of fifteen letters (as long as osu! allows) or one drawn with wide letters is wider than the plate and its room beside the value, and is cut or sticks out. A name is never shortened, so the plate or the value would have to give way.';

const COMPACT_NAME_RUNS_IN =
  'A name of fifteen letters drawn with wide letters is wider than the room the rank and the value leave it in the compact row, where a name is never shortened; an ordinary name fits.';

const SMALL_LABEL_OUT =
  'The label beside the combo is wider than the box of the small text when it is drawn with wide letters; the combo of an extreme play is as wide as the box and the label has nowhere to go.';

export const ALLOWED: readonly Allowed[] = [
  {
    pack: 'builtin:combo.small',
    rule: 'outside-pack',
    a: 'label-text',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: SMALL_LABEL_OUT,
  },
  {
    pack: 'builtin:leaderboard.compact',
    rule: 'same-row',
    a: 'name',
    b: 'value',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: COMPACT_NAME_RUNS_IN,
  },
  ...['name', 'name-follow', 'grade', 'grade-follow'].map((a): Allowed => ({
    pack: 'builtin:leaderboard.card',
    rule: 'outside-backing',
    a,
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['ordinary'],
    reason: CARD_NAME_OUT_OF_PLATE,
  })),
  ...['name', 'name-follow'].map((a): Allowed => ({
    pack: 'builtin:leaderboard.card',
    rule: 'outside-pack',
    a,
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['ordinary'],
    reason: CARD_NAME_OUT_OF_PLATE,
  })),
  {
    pack: 'builtin:leaderboard.card',
    rule: 'clipped',
    a: 'name-follow',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['ordinary'],
    reason: CARD_NAME_OUT_OF_PLATE,
  },
  {
    pack: 'builtin:leaderboard.card',
    rule: 'same-row',
    a: 'name',
    b: 'value',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: CARD_NAME_OUT_OF_PLATE,
  },
  {
    pack: 'builtin:leaderboard.card',
    rule: 'same-row',
    a: 'name-follow',
    b: 'value-follow',
    measurers: ['pessimistic'],
    tiers: ['ordinary'],
    reason: CARD_NAME_OUT_OF_PLATE,
  },
  {
    pack: 'builtin:leaderboard.avatar',
    rule: 'same-row',
    a: 'grade',
    b: 'value',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: VALUE_RUNS_IN,
  },
  {
    pack: 'builtin:leaderboard.avatar',
    rule: 'same-row',
    a: 'name',
    b: 'value',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: VALUE_RUNS_IN,
  },
  {
    pack: 'builtin:leaderboard.avatar',
    rule: 'same-row',
    a: 'stats',
    b: 'accuracy',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: STATS_RUN_INTO_ACCURACY,
  },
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
  ...allow('builtin:leaderboard', ['arc', 'arcade', 'block'], {
    rule: 'squashed',
    a: 'mods-text',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: MODS_SHRUNK_TO_FIT,
  }),
  ...allow('builtin:leaderboard', ['hairline'], {
    rule: 'squashed',
    a: 'mods',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: MODS_SHRUNK_TO_FIT,
  }),
  ...allow('builtin:beatmapCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'clipped',
    a: 'facts-ranked-1',
    measurers: ['pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'The second word of the ranked-date label is cut by the clip of the facts group when the facts are measured wide.',
  }),
  ...allow('builtin:strainGraph', ['hairline'], {
    rule: 'outside-pack',
    a: 'title-skills',
    measurers: ['pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'The skills after the title end about 10 px past the box when measured wide (wide letters with the label spacing); in the real font they end well inside it.',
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
