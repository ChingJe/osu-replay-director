/**
 * The text box problems the built-in looks have in the cases made from real answers of the osu!
 * API and are let pass, in the form of the other lists (`look-text-boxes-allowed.ts`): one entry
 * for a look, a rule and the texts, for the cases named in `where` (the categories of the
 * recording, never a player). A case that no longer finds the problem makes the entry stale, and a
 * problem no entry names fails the test: fixing a problem deletes its entry. The nodes ending in
 * `-follow` are those of a leaderboard that follows the play, in the case of the same name
 * followed by `, follow`.
 */
import type { Allowed } from '../../../test-support/look-allowlist.ts';

/** The cases of the leaderboards whose real rows have four or five mods. */
const MOD_STACK_CASES = [
  'score-many-mods-1',
  'score-many-mods-2',
  'score-many-mods-3',
  'score-lazer-mod-settings-1',
  'position-first',
  'position-40-to-50',
  'rank-top10-1',
  'rank-top10-2',
  'rank-1000-1',
  'rank-1000-2',
  'rank-50000-1',
  'rank-50000-2',
  'rank-500000-1',
  'rank-500000-2',
  'unranked-new-1',
  'unranked-new-2',
  'name-long+name-spaces-brackets',
  'name-short',
  'map-long-title',
  'map-loved',
  'score-lazer-only-1',
  'score-lazer-only-2',
  'score-mods-website-order-1',
  'score-mods-website-order-2',
];

/** The cases whose leaderboard has a row of a two-letter grade (SS or SSH written "SS"). */
const TWO_LETTER_GRADE_CASES = [
  ...MOD_STACK_CASES,
  'map-long-difficulty-name',
  'map-marathon',
  'map-high-stars',
  'map-qualified',
  'score-lazer-mod-settings-2',
  'position-not-on-board',
];

/** The cases of a play with 100.00 % accuracy, which is graded SS. */
const PERFECT_CASES = [
  'score-many-mods-1',
  'score-many-mods-2',
  'score-many-mods-3',
  'score-lazer-mod-settings-1',
  'position-first',
  'position-40-to-50',
];

/** The same cases, for the leaderboard that follows the play. */
const following = (cases: readonly string[]): string[] => cases.map((name) => `${name}, follow`);

/** The same cases with the leaderboard rows drawn without their pictures. */
const unpictured = (cases: readonly string[]): string[] =>
  cases.map((name) => `${name}, no picture`);

/** Both states of a leaderboard row: with its picture and without. */
const withAndWithoutPictures = (cases: readonly string[]): string[] => [
  ...cases,
  ...unpictured(cases),
];

const MODS_SHRUNK =
  'Real rows carry four or five mods (eight to ten characters), which the text of the mods writes whole, shrunk to the room of its column: cutting it would write another combination. It is the same squeeze as the known one of eight mods, from fewer mods, and below the least size worth reading; a skin with icons for the mods draws icons instead.';

const INITIAL_UNDER_GRADE =
  'Only in the state without the row’s picture. The grade is drawn on the corner of the row’s picture, squeezed to the picture’s width; the stand-in that replaces a missing picture has the name’s initial in its middle, and a two-letter grade (SS) reaches over it by up to ten pixels. In the listed cases, which all have such a row, a one-letter grade overlaps it by about two pixels too. Rows with their picture are not affected.';

const PERFECT_OUT_OF_BOX =
  'The accuracy line is “100.00%” and the grade “SS” in one row, right-aligned in the box: together they are wider than the box and the value starts left of it. Only a perfect play is this wide; the line has no squeeze of its own to give way.';

export const VARIETY_KNOWN: readonly Allowed[] = [
  ...(
    ['builtin:leaderboard.arc', 'builtin:leaderboard.arcade', 'builtin:leaderboard.block'] as const
  ).flatMap((pack): Allowed[] => [
    {
      pack,
      where: withAndWithoutPictures(MOD_STACK_CASES),
      rule: 'squashed',
      a: 'mods-text',
      measurers: ['font-widths'],
      tiers: ['extreme'],
      reason: MODS_SHRUNK,
    },
    {
      pack,
      where: following(withAndWithoutPictures(MOD_STACK_CASES)),
      rule: 'squashed',
      a: 'mods-text-follow',
      measurers: ['font-widths'],
      tiers: ['extreme'],
      reason: MODS_SHRUNK,
    },
  ]),
  {
    pack: 'builtin:leaderboard.hairline',
    where: withAndWithoutPictures(MOD_STACK_CASES),
    rule: 'squashed',
    a: 'mods',
    measurers: ['font-widths'],
    tiers: ['extreme'],
    reason: MODS_SHRUNK,
  },
  {
    pack: 'builtin:leaderboard.hairline',
    where: following(withAndWithoutPictures(MOD_STACK_CASES)),
    rule: 'squashed',
    a: 'mods-follow',
    measurers: ['font-widths'],
    tiers: ['extreme'],
    reason: MODS_SHRUNK,
  },
  {
    pack: 'builtin:leaderboard.arc',
    where: unpictured(TWO_LETTER_GRADE_CASES),
    rule: 'stacked',
    a: 'initial',
    b: 'grade',
    measurers: ['font-widths'],
    tiers: ['extreme'],
    reason: INITIAL_UNDER_GRADE,
  },
  {
    pack: 'builtin:leaderboard.arc',
    where: following(unpictured(TWO_LETTER_GRADE_CASES)),
    rule: 'stacked',
    a: 'initial-follow',
    b: 'grade-follow',
    measurers: ['font-widths'],
    tiers: ['extreme'],
    reason: INITIAL_UNDER_GRADE,
  },
  ...(['builtin:accuracy.arc', 'builtin:accuracy.arcade'] as const).map((pack): Allowed => ({
    pack,
    where: PERFECT_CASES,
    rule: 'outside-pack',
    a: 'value',
    measurers: ['font-widths'],
    tiers: ['extreme'],
    reason: PERFECT_OUT_OF_BOX,
  })),
  {
    pack: 'builtin:thumbnail.arcade',
    where: PERFECT_CASES,
    rule: 'squashed',
    a: 'grade',
    measurers: ['font-widths'],
    tiers: ['extreme'],
    reason:
      'The big grade of the thumbnail is written “SS” for a perfect play and squeezed to the room of one letter, to 0.52: below the least size worth reading. The grades the made-up data uses are single letters.',
  },
];
