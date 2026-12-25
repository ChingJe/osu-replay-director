/**
 * The width of a character of a number as a share of its size, by the numbers font of the theme:
 * expressions, for digits and for a comma or a point.
 */

export const DIGIT_ADVANCE = `match(theme.numbersFont, 'saira-semi-condensed', 0.54, 'outfit', 0.565, 'newsreader', 0.68, 0.6)`;
export const PUNCTUATION_ADVANCE = `match(theme.numbersFont, 'jetbrains-mono', 0.6, 0.27)`;
