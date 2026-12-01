import { describe, expect, it } from 'vitest';
import { boxAfterStyleChange } from '../src/styles/reference-frame.ts';
import type { StylePlace } from '../src/styles/reference-frame.ts';

const anchored: StylePlace = { placement: 'anchored' };
const box = (width: number, height: number): StylePlace => ({
  placement: 'box',
  defaultBox: { width, height },
});
const fill: StylePlace = { placement: 'fill', defaultBox: { width: 100, height: 50 } };

describe('the box of an element when its style changes', () => {
  it('is kept between styles that place themselves, fill the box or have the same natural size', () => {
    expect(boxAfterStyleChange(anchored, anchored)).toBe('keep');
    expect(boxAfterStyleChange(fill, fill)).toBe('keep');
    expect(boxAfterStyleChange(box(200, 60), box(200, 60))).toBe('keep');
  });

  it('keeps the place between a style drawn in a box and one that fills it, either way and whatever the sizes', () => {
    expect(boxAfterStyleChange(box(344, 162), fill)).toBe('keep');
    expect(boxAfterStyleChange(fill, box(344, 162))).toBe('keep');
    expect(boxAfterStyleChange(box(100, 50), fill)).toBe('keep');
  });

  it('takes the new natural size between boxes of different sizes', () => {
    expect(boxAfterStyleChange(box(200, 60), box(300, 120))).toEqual({ width: 300, height: 120 });
  });

  it('takes the new style’s own place between a style that places itself and one that is placed, or for a style not drawn', () => {
    expect(boxAfterStyleChange(anchored, box(200, 60))).toBe('own');
    expect(boxAfterStyleChange(box(200, 60), anchored)).toBe('own');
    expect(boxAfterStyleChange(anchored, fill)).toBe('own');
    expect(boxAfterStyleChange(fill, anchored)).toBe('own');
    expect(boxAfterStyleChange(undefined, box(200, 60))).toBe('own');
    expect(boxAfterStyleChange(box(200, 60), undefined)).toBe('own');
  });
});
