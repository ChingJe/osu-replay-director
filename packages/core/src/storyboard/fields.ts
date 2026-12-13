/**
 * The comma-separated fields of one storyboard line, read where they stand in the text: a large
 * storyboard has hundreds of thousands of command lines, and splitting each into strings, then
 * parsing those, made most of the garbage of decoding it. A field holds its start and end in the
 * text, and its number is read from the characters when it is plainly written (a sign, at most 15
 * digits, a point). Any other form (an exponent, white space, more digits, `Infinity`, a mistake)
 * goes to the parsers of `numbers.ts` as a string, so every value and every error is theirs.
 */

import {
  FieldError,
  MAX_PARSE_VALUE,
  inRange,
  parseDouble,
  parseFloat32,
  parseInt32,
  wholeInRange,
} from './numbers.ts';

/**
 * Up to this many digits the digits make a whole number below 2^53, which a double holds exactly;
 * dividing it by a power of ten up to 10^22 (exact too) then rounds once, to the double nearest to
 * the decimal, which is what `Number` gives.
 */
const QUICK_DIGITS = 15;
const POWERS_OF_TEN = [
  1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15,
];

const COMMA = 44;
const PLUS = 43;
const MINUS = 45;
const POINT = 46;
const ZERO = 48;
const NINE = 57;

export class Fields {
  private text = '';
  private starts = new Int32Array(16);
  private ends = new Int32Array(16);
  /** How many fields the line has: one more than its commas, as `String.split(',')` makes. */
  count = 0;

  /** Takes the fields of `text` from `start` to `end`. */
  read(text: string, start: number, end: number): void {
    this.text = text;
    let count = 0;
    let from = start;
    for (let i = start; i < end; i++) {
      if (text.charCodeAt(i) === COMMA) {
        this.set(count++, from, i);
        from = i + 1;
      }
    }
    this.set(count++, from, end);
    this.count = count;
  }

  private set(index: number, start: number, end: number): void {
    if (index === this.starts.length) {
      const starts = new Int32Array(index * 2);
      const ends = new Int32Array(index * 2);
      starts.set(this.starts);
      ends.set(this.ends);
      this.starts = starts;
      this.ends = ends;
    }
    this.starts[index] = start;
    this.ends[index] = end;
  }

  private check(index: number): void {
    if (index >= this.count) throw new FieldError(`missing field ${index}`);
  }

  /** Makes field `to` read as field `from`. */
  copy(to: number, from: number): void {
    this.check(to);
    this.check(from);
    this.starts[to] = this.starts[from]!;
    this.ends[to] = this.ends[from]!;
  }

  isEmpty(index: number): boolean {
    this.check(index);
    return this.starts[index] === this.ends[index];
  }

  string(index: number): string {
    this.check(index);
    return this.text.slice(this.starts[index], this.ends[index]);
  }

  /** Every field as a string, as `String.split(',')` gives them. */
  strings(): string[] {
    const strings: string[] = [];
    for (let i = 0; i < this.count; i++) strings.push(this.string(i));
    return strings;
  }

  /** `parseDouble` of the field. */
  double(index: number, limit = MAX_PARSE_VALUE): number {
    const value = this.quick(index, true);
    return Number.isNaN(value) ? parseDouble(this.string(index), limit) : inRange(value, limit);
  }

  /** `parseFloat32` of the field. */
  float32(index: number, limit = MAX_PARSE_VALUE): number {
    const value = this.quick(index, true);
    return Number.isNaN(value)
      ? parseFloat32(this.string(index), limit)
      : inRange(Math.fround(value), limit);
  }

  /** `parseInt32` of the field. */
  int32(index: number, limit = MAX_PARSE_VALUE): number {
    const value = this.quick(index, false);
    return Number.isNaN(value) ? parseInt32(this.string(index), limit) : wholeInRange(value, limit);
  }

  /**
   * The number of a field written as an optional sign, digits and (with `point`) a decimal point,
   * with 1 to 15 digits in all; NaN for any other field, which the parsers read instead.
   */
  private quick(index: number, point: boolean): number {
    this.check(index);
    const text = this.text;
    const end = this.ends[index]!;
    let i = this.starts[index]!;
    let negative = false;
    const sign = i < end ? text.charCodeAt(i) : 0;
    if (sign === PLUS || sign === MINUS) {
      negative = sign === MINUS;
      i++;
    }
    let whole = 0;
    let digits = 0;
    let decimals = -1;
    for (; i < end; i++) {
      const code = text.charCodeAt(i);
      if (code >= ZERO && code <= NINE) {
        whole = whole * 10 + (code - ZERO);
        digits++;
        if (decimals >= 0) decimals++;
      } else if (code === POINT && point && decimals < 0) {
        decimals = 0;
      } else {
        return Number.NaN;
      }
    }
    if (digits === 0 || digits > QUICK_DIGITS) return Number.NaN;
    const value = decimals > 0 ? whole / POWERS_OF_TEN[decimals]! : whole;
    return negative ? -value : value;
  }
}
