import { describe, expect, it } from 'vitest';
import { parseInteger, parseNumber } from '../src/text.ts';

/** The pattern before it was made linear; short inputs must keep the same verdicts. */
const OLD_DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

const NUMBERS: readonly string[] = [
  '0',
  '7',
  '-7',
  '+7',
  '007',
  '1.5',
  '1.',
  '.5',
  '-.5',
  '+.5',
  '1e3',
  '1E3',
  '1e+3',
  '1e-3',
  '1.5e3',
  '1.e3',
  '.5e3',
  '12345678901234567890',
  '0.1',
  '-0',
  '1e400',
  '-1e400',
  '',
  ' ',
  '.',
  '-',
  '+',
  '+-1',
  '--1',
  '1..5',
  '1.5.5',
  '.e3',
  'e3',
  '1e',
  '1e+',
  '1e3.5',
  '0x10',
  '0b11',
  'Infinity',
  '-Infinity',
  'NaN',
  '1_000',
  '1,5',
  '1 5',
  'abc',
  '1a',
  'a1',
  '١٢٣',
  '１２３',
];

describe('parseNumber', () => {
  it.each(NUMBERS)('keeps its verdict for %j', (text) => {
    const accepted = OLD_DECIMAL.test(text) && Number.isFinite(Number(text));
    expect(parseNumber(text, -999)).toBe(accepted ? Number(text) : -999);
  });

  it('trims the value and falls back for undefined', () => {
    expect(parseNumber('  2.5 ', 0)).toBe(2.5);
    expect(parseNumber(undefined, 4)).toBe(4);
    expect(parseInteger('3.9', 0)).toBe(3);
    expect(parseInteger('x', 8)).toBe(8);
  });

  it('rejects a very long run of digits followed by a bad character in linear time', () => {
    for (const bad of ['x', '.x', '1e', 'e5', '.5.']) {
      const text = '1'.repeat(200_000) + bad;
      const started = performance.now();
      expect(parseNumber(text, -1)).toBe(-1);
      expect(performance.now() - started).toBeLessThan(2_000);
    }
  });

  it('still accepts a very long valid number', () => {
    const text = `0.${'1'.repeat(200_000)}`;
    const started = performance.now();
    expect(parseNumber(text, -1)).toBeCloseTo(1 / 9, 10);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
