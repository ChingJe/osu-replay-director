/** What the compositor and the monitor share about a layer: what it turns about and how opaque it is. */
import { describe, expect, it } from 'vitest';
import { REFERENCE_FRAMES } from '@ord/core';
import { boxOfPlay, centreOf } from '../src/geometry/layer-place.ts';

describe('where a play-like layer turns about', () => {
  const playfield = { x: 384, y: 126, width: 1152, height: 864 };
  it('is the clip’s rectangle, else the playfield, else the frame', () => {
    const rect = { x: 10, y: 20, width: 30, height: 40 };
    const frame = REFERENCE_FRAMES.vertical;
    expect(boxOfPlay(rect, new Map([['playfield', playfield]]), frame)).toBe(rect);
    expect(boxOfPlay(null, new Map([['playfield', playfield]]), frame)).toBe(playfield);
    expect(boxOfPlay(null, new Map(), frame)).toBe(frame);
    expect(centreOf(playfield)).toEqual([960, 558]);
  });
});
