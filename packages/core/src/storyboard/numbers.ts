/**
 * Number parsing with the rules of the decoder osu!lazer uses for storyboards (MIT license; see
 * THIRD_PARTY_NOTICES.md): a malformed or out-of-range number makes the whole line be skipped,
 * and a `float` field is a 32-bit float, so a value such as 0.1 is not exactly 0.1.
 */

/** The largest value of a coordinate in a sprite's declaration. */
export const MAX_COORDINATE_VALUE = 131072;

/** The limit of every other number a storyboard line holds (`int.MaxValue`). */
export const MAX_PARSE_VALUE = 2147483647;

/** The white space .NET's number parsing allows around a number. */
const WHITE = '[\\t\\n\\v\\f\\r ]*';

const DECIMAL = new RegExp(`^${WHITE}[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?${WHITE}$`);
const WHOLE = new RegExp(`^${WHITE}[+-]?\\d+${WHITE}$`);
const INFINITY = new RegExp(`^${WHITE}[+-]?Infinity${WHITE}$`, 'i');

/** Thrown for a field the decoder cannot read; the line is skipped. */
export class FieldError extends Error {}

function decimal(input: string | undefined): number {
  if (input === undefined) throw new FieldError('missing field');
  if (INFINITY.test(input)) return input.includes('-') ? -Infinity : Infinity;
  if (!DECIMAL.test(input)) throw new FieldError(`not a number: ${input}`);
  return Number(input);
}

/** The value, or an error for one beyond `limit` either way or not a number. */
export function inRange(value: number, limit: number): number {
  if (value < -limit) throw new FieldError('value is too low');
  if (value > limit) throw new FieldError('value is too high');
  if (Number.isNaN(value)) throw new FieldError('not a number');
  return value;
}

/** `Parsing.ParseFloat`: a 32-bit float within `limit`. */
export function parseFloat32(input: string | undefined, limit = MAX_PARSE_VALUE): number {
  return inRange(Math.fround(decimal(input)), limit);
}

/** `Parsing.ParseDouble`: a double within `limit`. */
export function parseDouble(input: string | undefined, limit = MAX_PARSE_VALUE): number {
  return inRange(decimal(input), limit);
}

/** `Parsing.ParseInt`: a whole number that fits 32 bits and `limit`. */
export function parseInt32(input: string | undefined, limit = MAX_PARSE_VALUE): number {
  if (input === undefined) throw new FieldError('missing field');
  if (!WHOLE.test(input)) throw new FieldError(`not a whole number: ${input}`);
  return wholeInRange(Number(input.trim()), limit);
}

/** A whole number that fits 32 bits and `limit`, or an error. */
export function wholeInRange(value: number, limit: number): number {
  if (value < -2147483648 || value > 2147483647) throw new FieldError('value is too large');
  return inRange(value, limit);
}

/** The 32-bit float a C# `float.RadiansToDegrees` makes of an angle in radians. */
export function radiansToDegrees32(radians: number): number {
  // `(radians * 180f) / MathF.PI`, each step rounded to 32 bits.
  return Math.fround(Math.fround(radians * 180) / Math.fround(Math.PI));
}
