/**
 * The text box problems the built-in looks have in the cases made from real answers of the osu!
 * API and are let pass, in the form of the other lists (`look-text-boxes-allowed.ts`): one entry
 * for a look, a rule and the texts, for the cases named in `where` (the categories of the
 * recording, never a player). A case that no longer finds the problem makes the entry stale, and a
 * problem no entry names fails the test: fixing a problem deletes its entry. The nodes ending in
 * `-follow` are those of a leaderboard that follows the play, in the case of the same name
 * followed by `, follow`.
 */
import { allow } from '../../../test-support/look-allowlist.ts';
import type { Allowed } from '../../../test-support/look-allowlist.ts';

/** For the second ink's copy of a letter, which is drawn under the letter on purpose. */
const OVERPRINT =
  'The grade is printed twice, the second ink under the accent, a few pixels right and below it, so that the two letters overlap by design: the overprint is the look.';

export const VARIETY_KNOWN: readonly Allowed[] = [
  ...allow('builtin:results', ['riso'], {
    rule: 'same-row',
    a: 'grade-letter-ink',
    b: 'grade-letter',
    measurers: ['font-widths'],
    tiers: ['extreme'],
    reason: OVERPRINT,
  }),
  ...allow('builtin:thumbnail', ['riso'], {
    rule: 'same-row',
    a: 'grade-ink',
    b: 'grade',
    measurers: ['font-widths'],
    tiers: ['extreme'],
    reason: OVERPRINT,
  }),
  ...allow('builtin:thumbnail', ['riso'], {
    rule: 'same-row',
    a: 'grade-ink',
    b: 'acc',
    measurers: ['font-widths'],
    tiers: ['extreme'],
    reason:
      'The second ink of the grade, a few pixels right of it, reaches the accuracy beside it; the letter itself does not.',
  }),
  ...['grade', 'grade-ink'].flatMap((a) =>
    allow('builtin:thumbnail', ['riso'], {
      rule: 'squashed',
      a,
      measurers: ['font-widths'],
      tiers: ['extreme'],
      reason:
        'The two letters of a perfect play (SS) are drawn at 0.53 of the size of one letter in Nunito, a hair under the least squeeze; the grade of one letter is not shrunk.',
    }),
  ),
];
