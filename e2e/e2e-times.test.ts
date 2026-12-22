import { describe, expect, it } from 'vitest';
import { loneTail, summaryLines } from '../scripts/e2e-times.mjs';
import type { FileTime } from '../scripts/e2e-times.mjs';

/** A file that ran from `from` to `to`, seconds. */
const ran = (file: string, from: number, to: number): FileTime => ({
  file,
  startedAt: from * 1000,
  endedAt: to * 1000,
});

describe('the end of a lane with one worker at work', () => {
  it('is what runs after the last moment two files ran at once', () => {
    const tail = loneTail([ran('a', 0, 40), ran('b', 0, 30), ran('c', 30, 60), ran('d', 60, 100)]);
    expect(tail).toEqual({ ms: 60_000, files: ['c', 'd'] });
  });

  it('is not a gap of one worker between two of its files', () => {
    const tail = loneTail([ran('a', 0, 100), ran('b', 0, 30), ran('c', 35, 95)]);
    expect(tail).toEqual({ ms: 5000, files: ['a'] });
  });

  it('is the whole lane when the files ran one at a time', () => {
    expect(loneTail([ran('a', 5, 10), ran('b', 10, 25)]).ms).toBe(20_000);
    expect(loneTail([])).toEqual({ ms: 0, files: [] });
  });
});

describe('the summary of a run', () => {
  it('says every part, the longest five files and what the end waited for', () => {
    const parallel = [ran('a', 0, 100), ran('b', 0, 30), ran('c', 30, 70)];
    const lines = summaryLines(
      [
        { name: 'build', ms: 12_300 },
        { name: 'parallel lane', ms: 101_000, workers: 2, files: parallel },
        {
          name: 'serial lane',
          ms: 80_000,
          workers: 1,
          files: [ran('d', 0, 50), ran('e', 50, 51), ran('f', 51, 80)],
        },
      ],
      { a: 90, b: 25 },
    );
    expect(lines).toEqual([
      '  build             12 s',
      '  parallel lane    101 s',
      '  serial lane       80 s',
      '  total            193 s',
      '  longest files:',
      '    100 s  a',
      '     50 s  d',
      '     40 s  c',
      '     30 s  b',
      '     29 s  f',
      '  only one worker was busy for the last 30 s of the parallel lane: a',
      '  not in e2e/file-times.json, so not started first: c',
    ]);
  });

  it('is the parts alone when no file was timed', () => {
    expect(summaryLines([{ name: 'build', ms: 900 }], {})).toEqual([
      '  build      1 s',
      '  total      1 s',
    ]);
  });
});
