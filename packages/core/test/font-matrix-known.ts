/**
 * What the font matrix of the cards and the HUD styles (`font-matrix.test.ts`) finds and is left as it
 * is, as `pack | rule | text | other text`. In the fonts of the looks themselves it finds nothing. The numbers are never cut: a line of `squashed` is a text drawn evenly smaller.
 */

/** Every style of a look and its `Rank chase`. */
const withChase = (looks: readonly string[], rest: string): string[] =>
  looks.flatMap((look) => [`leaderboard.${look} | ${rest}`, `leaderboard.${look}-chase | ${rest}`]);

export const KNOWN: readonly string[] = [
  // The font's box, 0.7 px under the style's; the digits are inside.
  'score.hairline | outside-pack | value | ',
  // The comma counts as a letter with a descender: the digits themselves are 9 px above the line below.
  'pp.arc-vertical | same-row | value | second-value',
  // A full-combo pp of four digits beside a pp of four digits.
  'results.block | squashed | pp-fc | ',
  // Three digits of misses beside their name.
  'hitError.arcade | squashed | miss-value | ',
  // A rank of seven digits.
  'playerInfo.block | squashed | global-rank-number | ',
  // Four digits of misses with a combo of five, and scores of ten digits.
  ...withChase(['arcade'], 'squashed | misses | '),
  ...withChase(['facet'], 'squashed | score | '),
  'leaderboard.avatar | squashed | value | ',
  'leaderboard.card | squashed | value | ',
  // Newsreader is held by the box of the font, not by its glyphs (see `FLAT_GLYPHS`).
  ...withChase(['arc', 'riso'], 'squashed | rank-follow | '),
  ...withChase(['block'], 'same-row | combo | misses'),
  ...withChase(['block', 'facet'], 'stacked | initial | grade'),
  ...withChase(['block', 'facet'], 'stacked | initial-follow | grade-follow'),
];
