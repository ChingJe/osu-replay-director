/** Snapping a box to the frame, the safe areas and the other boxes. */
import { describe, expect, it } from 'vitest';
import { SAFE_AREAS, safeRect, snapLines, snapMove } from '../src/geometry/snapping.ts';

describe('snapping', () => {
  it('pulls an edge or the centre onto the frame, a safe area or another element', () => {
    const lines = snapLines([{ x: 1000, y: 500, width: 100, height: 50 }]);
    // The left edge 5 px from the frame's left edge.
    expect(snapMove({ x: 5, y: 300, width: 50, height: 50 }, lines).rect.x).toBe(0);
    // The centre 4 px off the frame's centre.
    const centred = snapMove({ x: 964 - 50, y: 300, width: 100, height: 40 }, lines);
    expect(centred.rect.x).toBe(910);
    expect(centred.guides).toContainEqual({ axis: 'x', at: 960 });
    // Title safe: 5 % of the frame in from each edge.
    const safe = safeRect(SAFE_AREAS[0]!.fraction);
    expect(safe).toEqual({ x: 96, y: 54, width: 1728, height: 972 });
    expect(snapMove({ x: 100, y: 58, width: 50, height: 50 }, lines).rect).toMatchObject({
      x: 96,
      y: 54,
    });
    // The other element's bottom edge.
    expect(snapMove({ x: 1300, y: 553, width: 40, height: 40 }, lines).rect.y).toBe(550);
    // Too far from every line: unchanged, no guides.
    const free = snapMove({ x: 300, y: 300, width: 33, height: 33 }, snapLines([]));
    expect(free.rect).toEqual({ x: 300, y: 300, width: 33, height: 33 });
    expect(free.guides).toEqual([]);
  });
});
