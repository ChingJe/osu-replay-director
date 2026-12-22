import { describe, expect, it } from 'vitest';
import {
  ANCHORS,
  OUTPUT_RESOLUTIONS,
  REFERENCE_FRAMES,
  outputSize,
  referenceFrameOf,
  referenceScale,
  toFrameRect,
} from '@ord/core';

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

describe('a vertical frame', () => {
  it('has the boxes of its reference frame as they are at 1080x1920, and at 2/3 at 720x1280', () => {
    const boxes = [
      { x: 24, y: 1500.5, width: 411.7, height: 96 },
      { x: 420, y: 900, width: 240, height: 120 },
      { x: 700.25, y: 12, width: 355.5, height: 60 },
      { x: 0, y: 0, width: 1080, height: 1920 },
    ];
    for (const anchor of ANCHORS) {
      for (const box of boxes) {
        const full = toFrameRect(box, 1080, 1920, anchor);
        const small = toFrameRect(box, 720, 1280, anchor);
        for (const side of ['x', 'y', 'width', 'height'] as const) {
          expect(full[side]).toBeCloseTo(box[side], 9);
          expect(small[side]).toBeCloseTo((box[side] * 2) / 3, 9);
        }
      }
    }
  });

  it('is the one of a size taller than wide', () => {
    expect(referenceFrameOf({ width: 720, height: 1280 })).toBe(REFERENCE_FRAMES.vertical);
    expect(referenceFrameOf({ width: 1280, height: 720 })).toBe(REFERENCE_FRAMES.horizontal);
    expect(referenceFrameOf({ width: 1000, height: 1000 })).toBe(REFERENCE_FRAMES.horizontal);
    expect(referenceScale({ width: 2160, height: 3840 })).toBe(2);
  });
});

describe('outputSize', () => {
  it('turns a size to the shape, whichever way it is', () => {
    expect(outputSize({ width: 1920, height: 1080 }, 'horizontal')).toEqual({
      width: 1920,
      height: 1080,
    });
    for (const size of [
      { width: 1920, height: 1080 },
      { width: 1080, height: 1920 },
    ])
      expect(outputSize(size, 'vertical')).toEqual({ width: 1080, height: 1920 });
  });
});
