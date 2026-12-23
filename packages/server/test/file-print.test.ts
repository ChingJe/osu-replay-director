import { describe, expect, it } from 'vitest';
import { samePair } from '../src/library/file-print.ts';
import type { FilePrint, PairPrint } from '../src/library/file-print.ts';

const print: FilePrint = ['10', '20', '30'];
const pair: PairPrint = { old: print, copy: print };

describe('samePair', () => {
  it('holds for a pair that is as it was', () => {
    expect(samePair(pair, { old: [...print], copy: [...print] })).toBe(true);
  });

  it.each([
    ['size', ['11', '20', '30']],
    ['modification time', ['10', '21', '30']],
    ['change time', ['10', '20', '31']],
  ] as [string, FilePrint][])('does not when the %s of either file differs', (_what, other) => {
    expect(samePair(pair, { ...pair, old: other })).toBe(false);
    expect(samePair(pair, { ...pair, copy: other })).toBe(false);
  });
});
