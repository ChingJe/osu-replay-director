/**
 * Small helpers for writing the expressions of a card's pack: numbers as the expression language
 * reads them, the colour a text stands on, the corner radius a look gives its plates and the
 * accent colour every card shares.
 */

import type { FigureWidths } from '../../../theme/font-measures.ts';
import type { CardTokens } from './token-types.ts';

/** A number as an expression reads it: no exponent, a negative one in brackets, rounded to 0.01. */
export function num(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const text = String(rounded);
  if (text.includes('e')) throw new RangeError(`${text} cannot be written in an expression`);
  return rounded < 0 ? `(${text})` : text;
}

/** What {@link fitSize} fits. */
export interface FitSpec {
  /** The widths of the look's number font (`lookFigures`). */
  readonly widths: FigureWidths;
  /**
   * Expressions of the lengths (in characters) of the texts to fit: the widest one decides, or
   * they are added when `line`. A long one is better a variable of the pack (`Tests.use`).
   */
  readonly lengths: readonly string[];
  /** The texts stand one after the other in one line, with `chars` more characters besides them. */
  readonly line?: { readonly chars: number };
  /**
   * A text of up to this many characters is drawn at `size` whatever its width (a count of 999),
   * but never more characters than fit `room` at `size`, so that nothing it allows can overflow.
   */
  readonly free?: number;
}

/** The expression of the length of a text, 0 for no text. */
export function lengthOf(text: string): string {
  return `length(${text} ?? '')`;
}

/** The test that a text (an expression) has something in it: not missing and not empty. */
export function present(text: string): string {
  return `${lengthOf(text)} > 0`;
}

/**
 * The size of a figure so that it stays within `room` px: `size` while it fits, smaller for a
 * longer one. Text cannot be measured in an expression, so the width of a figure of L characters
 * is estimated as the worst case of the look's font: the widest digit for every digit and the
 * comma for every thousands separator (one after every three digits, so a text of L characters
 * has floor((L - 1) / 4) of them). One size serves every text in `lengths`, so a row of counts
 * is drawn in one size, the longest figure's.
 */
export function fitSize(size: number, room: number, spec: FitSpec): string {
  const { digit, comma } = spec.widths;
  const ems = (length: string): string =>
    `(${length} * ${digit} - floor((${length} - 1) / 4) * ${num(digit - comma)})`;
  const widest = spec.lengths.length === 1 ? spec.lengths[0]! : `max(${spec.lengths.join(', ')})`;
  const width =
    spec.line === undefined
      ? ems(widest)
      : `(${spec.lengths.map(ems).join(' + ')} + ${num(spec.line.chars * digit)})`;
  const fit = `min(${num(size)}, ${num(room)} / ${width})`;
  if (spec.free === undefined) return fit;
  const free = Math.min(spec.free, Math.floor(room / (digit * size)));
  return `(${widest} <= ${free} ? ${num(size)} : ${fit})`;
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

/**
 * The corner radius of the plates of a look: the theme's, at most the look's cap (or `cap`). A look
 * that has no rounding (a cap of 0) writes 0 and does not read the theme's corners, so that the
 * Card corners of the theme change nothing for it.
 */
export function cornerRadius(tokens: CardTokens, cap: number = tokens.radiusCap): string {
  const limit = Math.min(cap, tokens.radiusCap);
  return limit <= 0 ? '0' : `min(theme.card.radius, ${num(limit)})`;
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
