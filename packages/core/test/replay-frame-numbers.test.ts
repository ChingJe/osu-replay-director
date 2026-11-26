import { describe, expect, it } from 'vitest';
import { decodeFrames } from '../src/replay/frames.ts';

const KEEP = { backInTime: 'keep' } as const;

function decode(entry: string): unknown {
  try {
    return decodeFrames(`10|${entry}|0|0,10|1|2|0`, KEEP).frames.map((f) => [f.time, f.x]);
  } catch (error) {
    return (error as { code?: string }).code ?? 'error';
  }
}

describe('decodeFrames numbers', () => {
  it.each(['0', '256.5', '-1.5', '+2', '.5', '1.', '1e2', ' 7 ', '1.5e1 ', '\t3'])(
    'reads %j as a coordinate',
    (text) => {
      expect(decode(text)).not.toBe('corruptFrames');
    },
  );

  it.each([
    '',
    ' ',
    '.',
    '-',
    '1..5',
    '1e',
    'e3',
    '0x10',
    'Infinity',
    'NaN',
    '1 5',
    '1a',
    '999999999',
  ])('rejects %j as a coordinate', (text) => {
    expect(decode(text)).toBe('corruptFrames');
  });

  it('rejects a very long run of digits followed by a bad character in linear time', () => {
    for (const bad of ['x', '.x', '1e', ' x']) {
      const started = performance.now();
      expect(decode('1'.repeat(200_000) + bad)).toBe('corruptFrames');
      expect(performance.now() - started).toBeLessThan(2_000);
    }
  });
});
