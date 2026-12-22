/** Snapping a box to the frame, the safe areas and the other boxes. */
import { describe, expect, it } from 'vitest';
import { REFERENCE_FRAMES } from '@ord/core';
import { SAFE_AREAS, safeRect, snapLines, snapMove } from '../src/geometry/snapping.ts';

const { horizontal, vertical } = REFERENCE_FRAMES;

describe('snapping', () => {
  it('pulls an edge or the centre onto the frame, a safe area or another element', () => {
    const lines = snapLines([{ x: 1000, y: 500, width: 100, height: 50 }], horizontal);
    // The left edge 5 px from the frame's left edge.
    expect(snapMove({ x: 5, y: 300, width: 50, height: 50 }, lines).rect.x).toBe(0);
    // The centre 4 px off the frame's centre.
    const centred = snapMove({ x: 964 - 50, y: 300, width: 100, height: 40 }, lines);
    expect(centred.rect.x).toBe(910);
    expect(centred.guides).toContainEqual({ axis: 'x', at: 960 });
    // Title safe: 5 % of the frame in from each edge.
    const safe = safeRect(SAFE_AREAS[0]!.fraction, horizontal);
    expect(safe).toEqual({ x: 96, y: 54, width: 1728, height: 972 });
    expect(snapMove({ x: 100, y: 58, width: 50, height: 50 }, lines).rect).toMatchObject({
      x: 96,
      y: 54,
    });
    // The other element's bottom edge.
    expect(snapMove({ x: 1300, y: 553, width: 40, height: 40 }, lines).rect.y).toBe(550);
    // Too far from every line: unchanged, no guides.
    const free = snapMove({ x: 300, y: 300, width: 33, height: 33 }, snapLines([], horizontal));
    expect(free.rect).toEqual({ x: 300, y: 300, width: 33, height: 33 });
    expect(free.guides).toEqual([]);
  });

  it('has the edges, the middle and the safe areas of a vertical frame', () => {
    const lines = snapLines([], vertical);
    expect(lines.x.slice(0, 3)).toEqual([0, 540, 1080]);
    expect(lines.y.slice(0, 3)).toEqual([0, 960, 1920]);
    expect(safeRect(0.9, vertical)).toEqual({ x: 54, y: 96, width: 972, height: 1728 });
    const centred = snapMove({ x: 443, y: 905, width: 200, height: 100 }, lines);
    expect(centred.rect).toMatchObject({ x: 440, y: 910 });
    expect(centred.guides).toEqual([
      { axis: 'x', at: 540 },
      { axis: 'y', at: 960 },
    ]);
  });
});
