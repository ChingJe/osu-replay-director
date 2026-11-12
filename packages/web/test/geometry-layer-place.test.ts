/** What the compositor and the monitor share about a layer: what it turns about and how opaque it is. */
import { describe, expect, it } from 'vitest';
import { REFERENCE_FRAME, boxOfPlay, centreOf } from '../src/geometry/layer-place.ts';

describe('where a play-like layer turns about', () => {
  const playfield = { x: 384, y: 126, width: 1152, height: 864 };
  it('is the clip’s rectangle, else the playfield, else the frame', () => {
    const rect = { x: 10, y: 20, width: 30, height: 40 };
    expect(boxOfPlay(rect, new Map([['playfield', playfield]]))).toBe(rect);
    expect(boxOfPlay(null, new Map([['playfield', playfield]]))).toBe(playfield);
    expect(boxOfPlay(null, new Map())).toBe(REFERENCE_FRAME);
    expect(centreOf(playfield)).toEqual([960, 558]);
  });
});
