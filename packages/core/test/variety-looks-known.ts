/**
 * The text box problems the built-in looks have in the cases made from real answers of the osu!
 * API and are let pass, in the form of the other lists (`look-text-boxes-allowed.ts`): one entry
 * for a look, a rule and the texts, for the cases named in `where` (the categories of the
 * recording, never a player). A case that no longer finds the problem makes the entry stale, and a
 * problem no entry names fails the test: fixing a problem deletes its entry. The nodes ending in
 * `-follow` are those of a leaderboard that follows the play, in the case of the same name
 * followed by `, follow`.
 */
import { OVERPRINT, allow } from '../../../test-support/look-allowlist.ts';
import type { Allowed } from '../../../test-support/look-allowlist.ts';

export const VARIETY_KNOWN: readonly Allowed[] = [
  ...allow('builtin:results', ['riso', 'riso-vertical'], {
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
];
