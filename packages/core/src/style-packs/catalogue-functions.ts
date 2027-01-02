/**
 * The functions of the expression language and the easings: what each takes and gives, with the
 * one-line note the generated reference prints (see `catalogue.ts` for the names a pack reads).
 */

import { dict } from './catalogue.ts';
import type { ExprType } from './catalogue.ts';
import { FORMAT_VERSION_5, FORMAT_VERSION_6 } from './types.ts';

/** The easing names an animation or `transition()` may use besides the calls in `EASING_CALLS`. */
export const EASING_NAMES = [
  'linear',
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'in-quad',
  'out-quad',
  'out-cubic',
  'out-quint',
  'in-back',
  'out-back',
  'in-out-back',
  'out-elastic',
] as const;

/**
 * The easings that are written as a call: `cubic-bezier(a, b, c, d)`, `steps(n)` and the back
 * curves with their own overshoot `out-back(s)`, `in-back(s)` and `in-out-back(s)`.
 */
export const EASING_CALLS = [
  'cubic-bezier',
  'steps',
  'in-back',
  'out-back',
  'in-out-back',
] as const;

/**
 * The operators of the expression language, as Markdown: `GUIDE.md` and the Functions section of
 * the generated reference both print this.
 */
export const OPERATORS_TEXT =
  'Operators, from the loosest to the tightest: `a ? b : c`, `??` (the left side, or the right one when the left has no value), `or`, `and`, `==` `!=`, `<` `<=` `>` `>=`, `+` `-`, `*` `/`, then `not` and the minus sign. Parentheses group. A binary `-` needs a space on each side (`a - b`), because names may hold a hyphen; `+` also joins texts. There are no others: the remainder is `mod(a, b)`, not `a % b`; a comparison is `==`, not `=`; and `and`, `or` and `not` take the place of `&&`, `||` and `!`.';

/** The largest overshoot a back curve call may ask for (`out-back(s)`). */
export const BACK_OVERSHOOT_MAX = 10;

/** The longest past `cursorSmooth()` may average, real ms. */
export const CURSOR_SMOOTH_MAX_MS = 1000;

/** How a function is called: its argument types, and the type it gives. */
export interface FunctionSignature {
  /** What the function does, in one line (printed in the generated reference). */
  description: string;
  args: readonly ExprType[];
  result: ExprType;
  /** Arguments from this index on may repeat the last type. */
  variadicFrom?: number;
  /** The fewest arguments (all of them when left out). */
  minArgs?: number;
  /** The format version that added it; every version has it when left out. */
  since?: number;
}

export const FUNCTIONS: Readonly<Record<string, FunctionSignature>> = dict<FunctionSignature>({
  min: {
    description: 'The smallest of the numbers.',
    args: ['number', 'number'],
    result: 'number',
    variadicFrom: 1,
  },
  max: {
    description: 'The largest of the numbers.',
    args: ['number', 'number'],
    result: 'number',
    variadicFrom: 1,
  },
  clamp: {
    description: '`clamp(x, low, high)`: x held between low and high.',
    args: ['number', 'number', 'number'],
    result: 'number',
  },
  sin: {
    description: '`sin(degrees)`: the sine of the angle, in degrees.',
    args: ['number'],
    result: 'number',
  },
  cos: {
    description: '`cos(degrees)`: the cosine of the angle, in degrees.',
    args: ['number'],
    result: 'number',
  },
  sqrt: {
    description: '`sqrt(x)`: the square root of x; no value below 0.',
    args: ['number'],
    result: 'number',
    since: FORMAT_VERSION_6,
  },
  atan2: {
    description:
      '`atan2(y, x)`: the angle of the point (x, y) from the positive x axis, in degrees from -180 to 180 (y down the screen turns clockwise, as `rotate` does); no value at (0, 0).',
    args: ['number', 'number'],
    result: 'number',
    since: FORMAT_VERSION_6,
  },
  abs: { description: 'The number without its sign.', args: ['number'], result: 'number' },
  round: { description: 'The nearest whole number.', args: ['number'], result: 'number' },
  floor: { description: 'The whole number at or below.', args: ['number'], result: 'number' },
  ceil: { description: 'The whole number at or above.', args: ['number'], result: 'number' },
  mod: {
    description: '`mod(a, b)`: the remainder of a divided by b, with the sign of b.',
    args: ['number', 'number'],
    result: 'number',
  },
  lerp: {
    description: '`lerp(a, b, t)`: a at t = 0, b at t = 1.',
    args: ['number', 'number', 'number'],
    result: 'number',
  },
  fixed: {
    description: '`fixed(x, n)`: the number written with n decimals.',
    args: ['number', 'number'],
    result: 'text',
  },
  thousands: {
    description:
      '`thousands(x, sep)`: the number rounded to a whole number and written with sep (at most 2 characters; a comma when left out) between thousands: `1,284`, or `1 284` with a space.',
    args: ['number', 'text'],
    result: 'text',
    minArgs: 1,
  },
  pad: {
    description: '`pad(x, n)`: the whole number written with leading zeros to n digits.',
    args: ['number', 'number'],
    result: 'text',
  },
  ease: {
    description:
      '`ease(t, easing)`: t (held between 0 and 1) put through the easing, which is a name or a call (`cubic-bezier(…)`, `steps(…)`, `out-back(s)`) written out, as an animation does; it may overshoot 0 to 1 (`out-back`).',
    args: ['number', 'easing'],
    result: 'number',
  },
  alpha: {
    description: '`alpha(colour, a)`: the colour with its opacity multiplied by a (0 to 1).',
    args: ['colour', 'number'],
    result: 'colour',
  },
  opacity: {
    description:
      '`opacity(colour)`: the opacity of the colour, 0 (clear) to 1; what `alpha` multiplies.',
    args: ['colour'],
    result: 'number',
    since: FORMAT_VERSION_5,
  },
  mix: {
    description: '`mix(a, b, t)`: the colour a at t = 0, b at t = 1.',
    args: ['colour', 'colour', 'number'],
    result: 'colour',
  },
  luma: {
    description:
      '`luma(colour)`: the relative luminance of the colour, 0 (black) to 1 (white), as WCAG 2.x defines it (the sRGB channels made linear, weighted 0.2126 red, 0.7152 green, 0.0722 blue). The alpha is ignored.',
    args: ['colour'],
    result: 'number',
  },
  'linear-gradient': {
    description:
      'A gradient: an angle, then colour stops (`linear-gradient(90deg, #fff, #000 80%)`).',
    args: [],
    result: 'gradient',
  },
  'radial-gradient': {
    description:
      'A round gradient: `circle`, then colour stops (`radial-gradient(circle, #0000 55%, #000000b3 130%)`). Its centre is the centre of the box it fills and its radius reaches the box’s farthest corner; a stop’s position is a share of that radius and may be above 100 %. Used as a fill, or as the colour of a text.',
    args: [],
    result: 'gradient',
  },
  transition: {
    description:
      '`transition(value, ms, easing)`: the value glides to each change over ms (only the values listed under Values `transition()` can smooth).',
    args: ['number', 'number', 'easing'],
    result: 'number',
  },
  since: {
    description:
      '`since(event)`: milliseconds since the event last happened; no value if it has not. It goes on counting once the play has stopped, on a fail or past its end.',
    args: ['text'],
    result: 'number',
  },
  cursorSmooth: {
    description: `\`cursorSmooth(axis, ms)\`: where the cursor was over the last ms real milliseconds, averaged with the latest moments weighing the most (the weight falls in a straight line to 0 at ms ago), on the axis \`'x'\` or \`'y'\` as \`cursor.x\` and \`cursor.y\` give it. The axis is \`'x'\` or \`'y'\` written out and ms a number written out, above 0 and at most ${CURSOR_SMOOTH_MAX_MS.toLocaleString('en-US')}. In a failure effect it slows with the picture, and a moment gives the same value however the video got there; no value where \`cursor.x\` has none.`,
    args: ['text', 'number'],
    result: 'number',
    since: FORMAT_VERSION_6,
  },
  // Texts. Characters are Unicode code points; a text is at most `textValueChars` long. A
  // missing argument gives no value, and so does a call outside what a function is defined for
  // (`ellipsis` below 1 character, `initial` of an empty text, an index `pick` has no argument
  // for). `hash` is the 32-bit FNV-1a of the text's UTF-16 code units: start at 2166136261, for
  // each unit xor it in and multiply by 16777619 modulo 2^32; the result is 0 to 4294967295.
  // `length` also counts the items of a list value (checked by hand, see `checkCall`).
  length: {
    description: 'The number of characters of a text, or of items of a list.',
    args: ['text'],
    result: 'number',
  },
  slice: {
    description:
      '`slice(text or list, from, to)`: the part from `from` up to `to`; a negative index counts from the end.',
    args: ['text', 'number', 'number'],
    result: 'text',
    minArgs: 2,
  },
  // Lists (checked by hand, see `checkCall`): `slice` also cuts a list value, `take(list, n)`
  // keeps its first `n` items (with a boolean field's name as a third argument, the first item
  // with that field true stays among them), and `indexOf(list, 'field')` is the place of the
  // first item with that field true. `bins(list, n)` merges a longer list into `n` items (the
  // peak of each stretch). `slice`, `take` and `bins` build a list, which only a variable and
  // the `each` of a `repeat` or `polygon` may hold.
  take: {
    description:
      '`take(list, n, field)`: the first n items; with a boolean field, the first item that has it true stays among them.',
    args: ['list', 'number', 'text'],
    result: 'list',
    minArgs: 2,
  },
  bins: {
    description:
      '`bins(list, n)`: the list cut into n (1 to 200) bins when it has more than n items, as it is otherwise; a bin is one item whose number fields are the largest of the bin’s and whose other fields are the first item’s.',
    args: ['list', 'number'],
    result: 'list',
  },
  indexOf: {
    description: '`indexOf(list, field)`: the place of the first item with the boolean field true.',
    args: ['list', 'text'],
    result: 'number',
  },
  ellipsis: {
    description:
      '`ellipsis(text, n)`: the text as it is when it has at most n characters, else its first n - 1 and …',
    args: ['text', 'number'],
    result: 'text',
  },
  initial: {
    description: 'The first character of the text, in capitals.',
    args: ['text'],
    result: 'text',
  },
  initials: {
    description:
      '`initials(text, n)`: the first letters of the first n words (1 to 8), in capitals.',
    args: ['text', 'number'],
    result: 'text',
  },
  upper: { description: 'The text in capitals.', args: ['text'], result: 'text' },
  hash: {
    description:
      'The 32-bit FNV-1a hash of the text, 0 to 4294967295: the same text gives the same number on every computer.',
    args: ['text'],
    result: 'number',
  },
  // `pick(i, a, b, …)`: the argument after `i` that is numbered `i` from 0; its type is the
  // type of the candidates, which must all be of one type (checked by hand, see `checkCall`).
  pick: {
    description: '`pick(i, a, b, …)`: the candidate numbered i from 0.',
    args: ['number', 'null', 'null'],
    result: 'null',
    variadicFrom: 2,
  },
  // `match(x, k1, v1, …, otherwise)`: the result paired with the first key `x` equals, else the
  // last argument. The keys are numbers, texts, true or false, or colours written out, all of the
  // type of `x`; the results are all of one type (checked by hand, see `checkCall`).
  match: {
    description:
      '`match(x, k1, v1, k2, v2, …, otherwise)`: the result after the key x equals, else the last argument. The keys are numbers, texts, true/false or colours written out (1 to 32 pairs, all the type of x, none twice); the results are all one type (not lists). No value for x gives no value.',
    args: ['null', 'null', 'null', 'null'],
    result: 'null',
    variadicFrom: 3,
  },
  countUp: {
    description:
      '`countUp(text, t)`: every number in the text multiplied by t (0 to 1), written as it was: the same decimals, with thousands separators if it had them (`#1,284` at 0.5 is `#642`).',
    args: ['text', 'number'],
    result: 'text',
  },
  'cubic-bezier': {
    description: 'An easing curve, for an animation or `transition()`.',
    args: ['number', 'number', 'number', 'number'],
    result: 'easing',
  },
  steps: {
    description: 'An easing that jumps in n equal steps.',
    args: ['number'],
    result: 'easing',
  },
  'in-back': {
    description:
      '`in-back(s)`: the easing `in-back` with the overshoot s (a number written out, 0 to 10; the bare name is 1.70158).',
    args: ['number'],
    result: 'easing',
  },
  'out-back': {
    description:
      '`out-back(s)`: the easing `out-back` with the overshoot s (a number written out, 0 to 10; the bare name is 1.70158).',
    args: ['number'],
    result: 'easing',
  },
  'in-out-back': {
    description:
      '`in-out-back(s)`: the easing `in-out-back` with the overshoot s (a number written out, 0 to 10; the bare name is 1.70158).',
    args: ['number'],
    result: 'easing',
  },
});

/**
 * The call the parser makes of a gradient's colour stop with a position
 * (`#ffffff00 80%`); it is not a function an author writes.
 */
export const STOP_FUNCTION = 'stop';

/** The shape word `radial-gradient()` starts with (the only shape: a circle). */
export const RADIAL_SHAPE = 'circle';
