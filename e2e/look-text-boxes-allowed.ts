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
 * For a font box taller than its pack, of a text that is held by its font box because it may have
 * a descender (a comma in a figure). Linux only: the font box of the Windows system font does not
 * reach past the pack's edge there. A text of capitals and digits only is held by its glyphs.
 */
const FONT_BOX_TALLER =
  "Real fonts only: the real font's ascent and descent make the text's box a little taller than the 36 px the pack is laid out in, so the box ends under a pixel past the pack's edge; the drawn glyphs are inside.";

/** For a long text that is squeezed to fit its box. */
const SQUEEZED_TO_FIT =
  'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).';

/** For a name, which is never cut and has no least size: it is made smaller to fit its room. */
const NAME_SHRUNK_TO_FIT =
  'A name is a username: fifteen of the widest letters (or a longer one the user typed in) are made smaller, evenly in width and height, to fit their room, below the least size a title is shrunk to, rather than shortened.';

/** For the second ink's copy of a letter, which is drawn under the letter on purpose. */
const OVERPRINT =
  'The grade is printed twice, the second ink under the accent, a few pixels right and below it, so that the two letters overlap by design: the overprint is the look.';

export const REAL_FONT_ALLOWED: readonly Allowed[] = [
  ...allow('builtin:results', ['riso'], {
    rule: 'same-row',
    a: 'grade-letter-ink',
    b: 'grade-letter',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason: OVERPRINT,
  }),
  ...allow('builtin:thumbnail', ['riso'], {
    rule: 'same-row',
    a: 'grade-ink',
    b: 'grade',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason: OVERPRINT,
  }),
  ...allow('builtin:thumbnail', ['riso'], {
    rule: 'same-row',
    a: 'grade-ink',
    b: 'acc',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'With the real fonts the second ink of the grade, a few pixels right of it, reaches the accuracy beside it; the letter itself does not.',
  }),
  ...['grade', 'grade-ink'].flatMap((a) =>
    allow('builtin:thumbnail', ['riso'], {
      rule: 'squashed',
      a,
      measurers: ['real-font'],
      tiers: ['extreme'],
      reason:
        'The two letters of a perfect play (SS) are drawn at 0.53 of the size of one letter in Nunito, a hair under the least squeeze; the grade of one letter is not shrunk.',
    }),
  ),
  ...allow('builtin:results', ['riso'], {
    rule: 'squashed',
    a: 'pp-fc',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A five-digit pp and its full-combo pp do not both fit the column beside the label; the full-combo one is shrunk to end at the card margin.',
  }),
  {
    pack: 'builtin:leaderboard.avatar',
    rule: 'squashed',
    a: 'name',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A name of fifteen of the widest letters (a capital W is 0.9 to 1.1 of the size wide) beside a score of ten digits: the row has room for the score at about a third of the room, the grade and the name at about 0.4 to 0.5 of its size, which is under the least squeeze that stays readable. The name is not cut and ends before the grade, but with the widest letter spacing in a wide font such as Nunito the grade and the value can still touch. Ordinary names are not shrunk.',
  },
  ...allow('builtin:leaderboard', ['arc'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A name of fifteen of the widest letters is shrunk to half its size to end before the pp; names that fit are not shrunk.',
  }),
  ...allow('builtin:leaderboard', ['arcade', 'block', 'hairline', 'riso'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A name of fifteen of the widest letters is shrunk to about half its size to end before the pp, above the least a name is shrunk to; names that fit are not shrunk.',
  }),
  {
    pack: 'builtin:leaderboard.compact',
    rule: 'squashed',
    a: 'name',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A name of fifteen of the widest letters on a row with mods is shrunk to about half its size to end before the column of the mods, above the least a name is shrunk to; names that fit are not shrunk, and a row without mods gives the name that room.',
  },
  ...allow('builtin:playerCard', ['arc', 'arcade', 'hairline', 'riso'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: NAME_SHRUNK_TO_FIT,
  }),
  ...allow('builtin:playerCard', ['arc', 'arcade', 'block', 'hairline', 'riso'], {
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
  ...allow('builtin:thumbnail', ['arc', 'hairline', 'riso'], {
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
