import { describe, expect, it } from 'vitest';
import { nearestKept } from '../src/ui/list-selection.ts';

describe('the row the keyboard goes to when its own row is gone', () => {
  const rows = ['a', 'b', 'c', 'd', 'e'];
  it.each([
    ['the one after it', 'c', ['a', 'b', 'd', 'e'], 'd'],
    ['the next still there after it', 'b', ['a', 'e'], 'e'],
    ['the one before it when none is after it', 'e', ['a', 'b', 'c', 'd'], 'd'],
    ['the one after the last that is gone, with no row given', null, ['a', 'c', 'e'], 'e'],
    ['none when no row is left', 'c', [], undefined],
  ])('is %s', (_name, gone, kept, to) => {
    expect(nearestKept(rows, new Set(kept), gone)).toBe(to);
  });
});
