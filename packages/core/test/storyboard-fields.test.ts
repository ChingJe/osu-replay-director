// The storyboard decoder reads lines and numbers in place instead of with `split`, `trim` and the
// number parsers; these tests hold the in-place reading to what those give.
import { describe, expect, it } from 'vitest';
import { Fields } from '../src/storyboard/fields.ts';
import { isWhite } from '../src/storyboard/lines.ts';
import { parseDouble, parseFloat32, parseInt32 } from '../src/storyboard/numbers.ts';

/** What `parse` makes of `text`: its value, or the error it throws. */
function outcome(parse: () => number): number | string {
  try {
    return parse();
  } catch (error) {
    return `error: ${(error as Error).message}`;
  }
}

/** The value with -0 told apart from 0, which `toEqual` does too; written out for the message. */
const exact = (value: number | string): string =>
  typeof value === 'number' && Object.is(value, -0) ? '-0' : String(value);

const TRICKY = [
  '0',
  '-0',
  '+0',
  '-0.000',
  '5.',
  '.5',
  '-.5',
  '+.5',
  '.',
  '-',
  '+',
  '',
  '007',
  '0.1',
  '0.3',
  '-123.456',
  '320.000000001',
  '123456789012345',
  '1234567890123456',
  '0.000000000000001',
  '0.0000000000000001',
  '9007199254740993',
  '2147483647',
  '2147483648',
  '-2147483648',
  '-2147483649',
  '1e3',
  '1.5E-2',
  ' 12 ',
  '\t3',
  'Infinity',
  '-infinity',
  'NaN',
  '0x10',
  '1.2.3',
  '--1',
  '1-',
  '١٢',
];

/** Seeded decimal texts of 1 to 17 digits, with and without a sign and a point. */
function randomNumbers(count: number): string[] {
  let state = 12345;
  const next = (): number => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state / 4294967296;
  };
  const texts: string[] = [];
  for (let i = 0; i < count; i++) {
    const digits = 1 + Math.floor(next() * 17);
    let text = '';
    for (let k = 0; k < digits; k++) text += String(Math.floor(next() * 10));
    if (next() < 0.6) {
      const point = Math.floor(next() * (digits + 1));
      text = `${text.slice(0, point)}.${text.slice(point)}`;
    }
    const sign = next();
    texts.push(sign < 0.3 ? `-${text}` : sign < 0.4 ? `+${text}` : text);
  }
  return texts;
}

describe('reading a line in place', () => {
  it('takes as white space exactly the characters trim removes', () => {
    const differing: number[] = [];
    for (let code = 0; code <= 0xffff; code++) {
      if (isWhite(code) !== (String.fromCharCode(code).trim() === '')) differing.push(code);
    }
    expect(differing).toEqual([]);
  });

  it('splits a line into the fields split(",") makes', () => {
    const fields = new Fields();
    for (const line of ['', ',', 'F,0,1,,2', ' M,0,100,200,1,2,3,4 ', 'a,,b,']) {
      // The line is read in the middle of a longer text, as the decoder reads it.
      fields.read(`xx${line}yy`, 2, 2 + line.length);
      expect(fields.strings()).toEqual(line.split(','));
      expect(fields.count).toBe(line.split(',').length);
    }
  });
});

describe('reading a number in place', () => {
  const texts = [...TRICKY, ...randomNumbers(20_000)];
  const fields = new Fields();
  const read = (text: string): void => {
    // A field between others, so that the characters around it are not taken in.
    fields.read(`-1,${text},-2`, 0, text.length + 6);
  };

  it('gives what parseDouble gives', () => {
    for (const text of texts) {
      read(text);
      expect(exact(outcome(() => fields.double(1))), text).toBe(
        exact(outcome(() => parseDouble(text))),
      );
    }
  });

  it('gives what parseFloat32 gives, also within a smaller limit', () => {
    for (const text of texts) {
      read(text);
      expect(exact(outcome(() => fields.float32(1))), text).toBe(
        exact(outcome(() => parseFloat32(text))),
      );
      expect(exact(outcome(() => fields.float32(1, 131072))), text).toBe(
        exact(outcome(() => parseFloat32(text, 131072))),
      );
    }
  });

  it('gives what parseInt32 gives', () => {
    for (const text of texts) {
      read(text);
      expect(exact(outcome(() => fields.int32(1))), text).toBe(
        exact(outcome(() => parseInt32(text))),
      );
    }
  });

  it('reports a field the line does not have', () => {
    read('1');
    expect(outcome(() => fields.double(3))).toBe('error: missing field 3');
  });
});
