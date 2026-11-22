/**
 * Small helpers for writing the expressions of a card's pack: numbers as the expression language
 * reads them, the colour a text stands on, the corner radius a look gives its plates and the
 * accent colour every card shares.
 */

import type { CardTokens } from './tokens.ts';

/** A number as an expression reads it: no exponent, a negative one in brackets, rounded to 0.01. */
export function num(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const text = String(rounded);
  if (text.includes('e')) throw new RangeError(`${text} cannot be written in an expression`);
  return rounded < 0 ? `(${text})` : text;
}

/** The accent colour of the card (the pack's parameter). */
export const ACCENT = 'var(--accent)';

/** The luminance above which a colour is light enough to carry dark ink. */
const LIGHT_BACKGROUND = 0.18;

/**
 * The ink for text written on `background` (a colour expression): the theme's solid surface on a
 * light background, white on a dark one, so that a changed accent is still readable.
 */
export function inkOn(background: string): string {
  return `luma(${background}) > ${LIGHT_BACKGROUND} ? theme.surfaceSolid : #ffffff`;
}

/** The corner radius of the plates of a look: the theme's, at most the look's cap (or `cap`). */
export function cornerRadius(tokens: CardTokens, cap: number = tokens.radiusCap): string {
  return `min(theme.card.radius, ${num(Math.min(cap, tokens.radiusCap))})`;
}

/** The colour of the thin lines of a card: the muted text colour, faint. */
export const RULE_COLOUR = 'alpha(theme.muted, 0.24)';

/** The test that holds when any of `tests` does (in brackets, so that it can be one of several). */
export function anyOf(tests: readonly string[]): string {
  return tests.length === 1 ? tests[0]! : `(${tests.map((test) => `(${test})`).join(' or ')})`;
}

/** The expression of a colour a look names: its accent, the theme's text or muted colour, or a literal. */
export function tokenColour(name: string): string {
  if (name === 'accent') return ACCENT;
  if (name === 'text') return 'theme.text';
  if (name === 'muted') return 'theme.muted';
  return name;
}
