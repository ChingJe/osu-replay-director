/**
 * What the text box checks of the real fonts (`look-checks.e2e.ts`) find in the built-in styles
 * today and let pass; the rules of the list are those of the unit tests' one
 * (`packages/core/test/look-text-boxes-allowed.ts`), with the measurer always `real-font`. A
 * problem that depends on the system's fonts (the CJK ones: WenQuanYi under WSL, the system fonts
 * on Windows) names the platforms it is found on.
 */
import { allow } from '../test-support/look-allowlist.ts';
import type { Allowed } from '../test-support/look-allowlist.ts';

/**
 * For a font box taller than its pack. Most of the entries are for Linux only: the font box of
 * the Windows system font does not reach past the pack's edge there.
 */
const FONT_BOX_TALLER =
  "Real fonts only: the real font's ascent and descent make the text's box a little taller than the 36 px the pack is laid out in, so the box ends under a pixel past the pack's edge; the drawn glyphs are inside.";

/** For a long text that is squeezed to fit its box. */
const SQUEEZED_TO_FIT =
  'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).';

/** For a name, which is never cut and has no least size: it is made smaller to fit its room. */
const NAME_SHRUNK_TO_FIT =
  'A name is a username: fifteen of the widest letters (or a longer one the user typed in) are made smaller, evenly in width and height, to fit their room, below the least size a title is shrunk to, rather than shortened.';

/** For a long figure that is squeezed to fit the space the pack leaves for it. */
const FIGURE_SQUEEZED =
  'A figure of seven to ten characters is shrunk to fit the space the pack leaves for it, past the least squeeze that stays readable.';

/** For the grade box of the stand-in avatar, which sticks out on Windows only. */
const GRADE_BOX_WINDOWS =
  'Windows fonts: the box of the grade letter, 17 to 18 px high, sticks 2 to 3 px out of the corner badge of the stand-in avatar it is set on.';

/** For the mods of a row of an extreme combination (eight mods, sixteen characters), which are written whole. */
const MODS_SHRUNK_TO_FIT =
  'A combination of eight mods (sixteen characters) is written whole, shrunk to the room of its plate: cutting it would write another combination. The shrink is the price of an extreme combination; the ordinary ones are not squashed.';

/** For the rows of the standalone styles of the Showcase, which a name of fifteen wide letters or a ten-digit value outgrows. */
const ROW_RUNS_IN =
  'The Showcase leaderboard rows give a name, a grade and a value the room of ordinary data; a name of fifteen of the widest letters, or a ten-digit value, is wider than that and the row runs into its neighbour or its plate, as no name is shortened. The rows of ordinary data fit.';

const ROW_RUNS_OUT_OF_PLATE =
  "The rows of the Showcase cards and of the avatar leaderboard are laid out for the names of ordinary players; with the real fonts a name or a grade box ends a few pixels past the plate's or the pack's edge, and a long name is cut by its row. These rows were not checked before, and the problem is not one of the letter spacing.";

export const REAL_FONT_ALLOWED: readonly Allowed[] = [
  {
    pack: 'builtin:leaderboard.avatar',
    rule: 'outside-pack',
    a: 'grade',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: ROW_RUNS_OUT_OF_PLATE,
  },
  {
    pack: 'builtin:leaderboard.avatar',
    rule: 'outside-backing',
    a: 'grade',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: ROW_RUNS_OUT_OF_PLATE,
  },
  ...(
    [
      ['builtin:leaderboard.avatar', 'extreme'],
      ['builtin:leaderboard.card', 'extreme'],
      ['builtin:leaderboard.compact', 'extreme'],
    ] as const
  ).map(([pack, tier]): Allowed => ({
    pack,
    rule: 'same-row',
    a: 'name',
    b: 'value',
    measurers: ['real-font'],
    tiers: [tier],
    reason: ROW_RUNS_IN,
  })),
  ...['name', 'name-follow', 'grade', 'grade-follow'].map((a): Allowed => ({
    pack: 'builtin:leaderboard.card',
    rule: 'outside-backing',
    a,
    measurers: ['real-font'],
    tiers: ['ordinary'],
    reason: ROW_RUNS_OUT_OF_PLATE,
  })),
  ...['name', 'name-follow'].map((a): Allowed => ({
    pack: 'builtin:leaderboard.card',
    rule: 'outside-pack',
    a,
    measurers: ['real-font'],
    tiers: ['ordinary'],
    reason: ROW_RUNS_OUT_OF_PLATE,
  })),
  {
    pack: 'builtin:leaderboard.card',
    rule: 'clipped',
    a: 'name-follow',
    measurers: ['real-font'],
    tiers: ['ordinary'],
    reason: ROW_RUNS_OUT_OF_PLATE,
  },
  ...(
    [
      ['clipped', 'accuracy-follow'],
      ['clipped', 'stats-follow'],
      ['outside-backing', 'accuracy'],
      ['outside-backing', 'accuracy-follow'],
      ['outside-backing', 'stats'],
      ['outside-backing', 'stats-follow'],
    ] as const
  ).map(([rule, a]): Allowed => ({
    pack: 'builtin:leaderboard.avatar',
    rule,
    a,
    measurers: ['real-font'],
    tiers: ['ordinary'],
    platforms: ['win32'],
    reason:
      'Windows fonts: the stats and the accuracy of a row of the avatar leaderboard are wider than the room the row leaves them and end past the plate or are cut by the row; the same texts fit with the Linux fonts. The row is laid out for ordinary data.',
  })),
  ...allow('builtin:leaderboard', ['arc', 'arcade', 'block'], {
    rule: 'squashed',
    a: 'mods-text',
    measurers: ['real-font'],
    tiers: ['extreme'],
    platforms: ['linux', 'win32'],
    reason: MODS_SHRUNK_TO_FIT,
  }),
  ...allow('builtin:leaderboard', ['hairline'], {
    rule: 'squashed',
    a: 'mods',
    measurers: ['real-font'],
    tiers: ['extreme'],
    platforms: ['linux', 'win32'],
    reason: MODS_SHRUNK_TO_FIT,
  }),
  ...allow('builtin:thumbnail', ['arc', 'hairline', 'arcade'], {
    rule: 'same-row',
    a: 'grade',
    b: 'caption-accent',
    measurers: ['real-font'],
    tiers: ['extreme'],
    platforms: ['linux', 'win32'],
    reason:
      'The grade runs into the caption beside it when the caption is a long mod list (a speed mod with a rate of its own writes the rate after it).',
  }),
  ...allow('builtin:accuracy', ['hairline'], {
    rule: 'outside-pack',
    a: 'grade',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason: FONT_BOX_TALLER,
  }),
  ...allow('builtin:accuracy', ['hairline'], {
    rule: 'outside-pack',
    a: 'percent',
    measurers: ['real-font'],
    platforms: ['linux'],
    tiers: ['extreme', 'ordinary'],
    reason: FONT_BOX_TALLER,
  }),
  ...allow('builtin:accuracy', ['hairline'], {
    rule: 'outside-pack',
    a: 'value',
    measurers: ['real-font'],
    platforms: ['linux'],
    tiers: ['extreme', 'ordinary'],
    reason: FONT_BOX_TALLER,
  }),
  ...allow('builtin:bpm', ['hairline'], {
    rule: 'outside-pack',
    a: 'value',
    measurers: ['real-font'],
    platforms: ['linux'],
    tiers: ['extreme', 'ordinary'],
    reason: FONT_BOX_TALLER,
  }),
  ...allow('builtin:keys', ['hairline'], {
    rule: 'squashed',
    a: 'count-1',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: FIGURE_SQUEEZED,
  }),
  ...allow('builtin:keys', ['hairline'], {
    rule: 'squashed',
    a: 'count-2',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: FIGURE_SQUEEZED,
  }),
  ...allow('builtin:leaderboard', ['block'], {
    rule: 'outside-backing',
    a: 'grade',
    measurers: ['real-font'],
    platforms: ['win32'],
    tiers: ['extreme', 'ordinary'],
    reason: GRADE_BOX_WINDOWS,
  }),
  ...allow('builtin:leaderboard', ['block'], {
    rule: 'outside-backing',
    a: 'grade-follow',
    measurers: ['real-font'],
    platforms: ['win32'],
    tiers: ['extreme', 'ordinary'],
    reason: GRADE_BOX_WINDOWS,
  }),
  ...allow('builtin:leaderboard', ['arc'], {
    rule: 'same-row',
    a: 'initial-follow',
    b: 'grade-follow',
    measurers: ['real-font'],
    platforms: ['win32'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "Windows fonts: the boxes of the stand-in avatar's initial and of the grade letter at its corner, which ends at the picture's edge, overlap by more than half their height, so they count as one row, and by about 1 to 3.5 px across (the letters themselves keep their side bearings).",
  }),
  ...allow('builtin:leaderboard', ['arc'], {
    rule: 'same-row',
    a: 'initial',
    b: 'grade',
    measurers: ['real-font'],
    platforms: ['win32'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "Windows fonts: the boxes of the stand-in avatar's initial and of the grade letter at its corner overlap by more than half their height, so they count as one row, and by under 3 px across (on Linux they only stack, see the entry for that).",
  }),
  ...allow('builtin:leaderboard', ['arc'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A name of fifteen of the widest letters is shrunk to half its size to end before the pp; names that fit are not shrunk.',
  }),
  ...allow('builtin:leaderboard', ['arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A name of fifteen of the widest letters is shrunk to about half its size to end before the pp, above the least a name is shrunk to; names that fit are not shrunk.',
  }),
  ...allow('builtin:leaderboard', ['arc'], {
    rule: 'stacked',
    a: 'initial',
    b: 'grade',
    measurers: ['real-font'],
    platforms: ['linux'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "The stand-in avatar's initial and the grade letter at its corner overlap by under 3 px in the real font.",
  }),
  ...allow('builtin:leaderboard', ['arc'], {
    rule: 'same-row',
    a: 'initial',
    b: 'grade',
    measurers: ['real-font'],
    platforms: ['linux'],
    tiers: ['ordinary'],
    reason:
      "The stand-in avatar's initial and the grade letter at its corner, which ends at the picture's edge, overlap by about 2 px across in the real font (they count as one row there).",
  }),
  ...allow('builtin:leaderboard', ['arc'], {
    rule: 'same-row',
    a: 'initial-follow',
    b: 'grade-follow',
    measurers: ['real-font'],
    platforms: ['linux'],
    tiers: ['ordinary'],
    reason:
      "The stand-in avatar's initial and the grade letter at its corner, which ends at the picture's edge, overlap by about 2 px across in the real font (they count as one row there).",
  }),
  ...allow('builtin:leaderboard', ['arc'], {
    rule: 'stacked',
    a: 'initial-follow',
    b: 'grade-follow',
    measurers: ['real-font'],
    platforms: ['linux'],
    tiers: ['ordinary'],
    reason:
      "The stand-in avatar's initial and the grade letter at its corner overlap by under 3 px in the real font.",
  }),
  ...allow('builtin:playerCard', ['arc', 'arcade', 'hairline'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: NAME_SHRUNK_TO_FIT,
  }),
  ...allow('builtin:playerCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'off-name',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: NAME_SHRUNK_TO_FIT,
  }),
  ...allow('builtin:results', ['arcade'], {
    rule: 'squashed',
    a: 'creator',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: NAME_SHRUNK_TO_FIT,
  }),
  ...allow('builtin:score', ['hairline'], {
    rule: 'outside-pack',
    a: 'value',
    measurers: ['real-font'],
    platforms: ['linux'],
    tiers: ['extreme', 'ordinary'],
    reason: FONT_BOX_TALLER,
  }),
  ...allow('builtin:stars', ['hairline'], {
    rule: 'outside-pack',
    a: 'value',
    measurers: ['real-font'],
    platforms: ['linux'],
    tiers: ['extreme', 'ordinary'],
    reason: FONT_BOX_TALLER,
  }),
  ...allow('builtin:thumbnail', ['arcade'], {
    rule: 'outside-pack',
    a: 'result-text',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "The result's text box is taller than its glyphs and reaches under 2 px past the top of the picture; the drawn glyphs do not.",
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade'], {
    rule: 'same-row',
    a: 'combo-text',
    b: 'grade',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "Checker limit: the box of the big grade letter (the font's ascent and descent at a very large size) reaches up past the rule that carries the combo; the drawn letter does not touch it.",
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'hairline'], {
    rule: 'same-row',
    a: 'grade',
    b: 'caption-plain',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'The caption with the list of every mod is wider than the room beside the big grade letter, whose box it shares a row with.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'hairline'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: SQUEEZED_TO_FIT,
  }),
  ...allow('builtin:thumbnail', ['arcade'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: SQUEEZED_TO_FIT,
  }),
  ...allow('builtin:thumbnail', ['block'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason: SQUEEZED_TO_FIT,
  }),
];
