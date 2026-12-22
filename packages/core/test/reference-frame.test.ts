import { describe, expect, it } from 'vitest';
import { ANCHORS, OUTPUT_RESOLUTIONS, toFrameRect } from '@ord/core';

/** Left, middle and right third, the exact borders of the thirds, fractions, and outside the frame. */
const RECTS = [
  { x: 24, y: 317.3, width: 411.7, height: 96 },
  { x: 540, y: 330, width: 200, height: 220 },
  { x: 655.25, y: 0.1, width: 609.4, height: 1079.9 },
  { x: 1180, y: 700, width: 200, height: 61 },
  { x: 1496.35, y: 1033.7, width: 399.99, height: 33.3 },
  { x: -250.5, y: -10, width: 2500, height: 1200 },
];

describe('toFrameRect', () => {
  it('places a box in every horizontal size to the last bit as recorded', () => {
    const placed: Record<string, string[]> = {};
    for (const { width, height } of OUTPUT_RESOLUTIONS) {
      for (const anchor of ANCHORS) {
        placed[`${width}x${height} ${anchor}`] = RECTS.map((rect) => {
          const at = toFrameRect(rect, width, height, anchor);
          return `${at.x} ${at.y} ${at.width} ${at.height}`;
        });
      }
    }
    expect(placed).toMatchSnapshot();
  });
});
