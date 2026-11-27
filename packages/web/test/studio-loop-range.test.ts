/** The range a loop plays: the In and Out marks, held within the time line. */
import { describe, expect, it } from 'vitest';
import { loopWithin } from '../src/studio/control/preview-control.ts';

describe('the range of a loop', () => {
  it('is the whole time line without marks and the marks within it', () => {
    expect(loopWithin({ in: null, out: null }, 10_000)).toEqual({ in: 0, out: 10_000 });
    expect(loopWithin({ in: 2000, out: 6000 }, 10_000)).toEqual({ in: 2000, out: 6000 });
  });

  it('holds an Out mark past the end of a time line that got shorter at the end', () => {
    expect(loopWithin({ in: 2000, out: 9000 }, 7000)).toEqual({ in: 2000, out: 7000 });
  });

  it('is no loop when the In mark is at or past the end', () => {
    expect(loopWithin({ in: 7000, out: 9000 }, 7000)).toBeNull();
  });
});
