/**
 * What the checks of the widest letter spacing (`look-text-boxes-spaced-*.test.ts`) find in a
 * built-in style that it does not have at the spacing the style was made for, and let pass: the
 * problems of the style in a combination of fonts that come from the letters being capitals or
 * from the fonts, not from the spacing, listed so that they are not lost. Every entry must still
 * be found, or it is stale and the check fails, and each carries its reason. A label that would
 * run into something at a wider spacing says so in the style (`fitSpacing`).
 */
import type { SpacedException } from './look-spacing.ts';

/** For a label of a small size set in Newsreader, whose optical size makes small letters wide. */
const NEWSREADER_LABEL =
  "Only with Newsreader on the body role, at 0.5 em of letter spacing and in capitals: a small label is set at the font's small optical size, which is wider than its default, and its fit to the room (`fitSpacing`) goes a hair under the least squeeze the check allows (0.53 to 0.55 of its width, against 0.55). The built-in themes do not set Newsreader on the body role.";

export const SPACED_EXCEPTIONS: readonly SpacedException[] = [
  {
    pack: 'builtin:hitError.arcade',
    rule: 'squashed',
    a: 'ok-label',
    reason: NEWSREADER_LABEL,
  },
  {
    pack: 'builtin:hitError.arcade',
    rule: 'squashed',
    a: 'miss-label',
    reason: NEWSREADER_LABEL,
  },
  {
    pack: 'builtin:keys.riso',
    rule: 'outside-backing',
    a: 'speed-2-value',
    reason:
      'Only with Newsreader on every role, at 0.5 em of letter spacing: the speed of the second key is set in the numbers font, which is wider in Newsreader than in the fonts the look was made for, and its digits reach past the paper chip they are printed on by a pixel or two. The built-in themes do not set Newsreader on the numbers role.',
  },
  {
    pack: 'builtin:leaderboard.avatar',
    rule: 'squashed',
    a: 'rank-follow',
    reason: NEWSREADER_LABEL,
  },
];
