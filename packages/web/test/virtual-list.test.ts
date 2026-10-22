import { describe, expect, it } from 'vitest';
import { scrollToReveal, visibleRange } from '../src/library/virtual-list.ts';
import type { ListGeometry } from '../src/library/virtual-list.ts';

/** Rows 40 px tall with 10 px between them, 20 px of padding above and 30 px below. */
const ROWS: ListGeometry = {
  columns: 1,
  rowHeight: 40,
  gap: 10,
  paddingTop: 20,
  paddingBottom: 30,
};
/** A grid of 3 columns. */
const GRID: ListGeometry = { ...ROWS, columns: 3 };

describe('visible range', () => {
  it('measures the whole list', () => {
    // 100 rows: 100 × 40 + 99 × 10 + 20 + 30.
    expect(visibleRange(100, ROWS, 0, 200, 0).totalHeight).toBe(5040);
    expect(visibleRange(1, ROWS, 0, 200, 0).totalHeight).toBe(90);
    // 10 items in 3 columns take 4 rows.
    expect(visibleRange(10, GRID, 0, 200, 0).totalHeight).toBe(4 * 40 + 3 * 10 + 50);
  });

  it('renders nothing for an empty list', () => {
    expect(visibleRange(0, ROWS, 0, 500, 3)).toEqual({
      first: 0,
      end: 0,
      offsetTop: 20,
      totalHeight: 50,
    });
  });

  it('renders the rows in view at the top', () => {
    // Rows start at 20, 70, 120, 170, 220: the first four are in a 200 px view.
    expect(visibleRange(100, ROWS, 0, 200, 0)).toEqual({
      first: 0,
      end: 4,
      offsetTop: 20,
      totalHeight: 5040,
    });
  });

  it('leaves out rows that only touch the view or sit in a gap', () => {
    // From 60 to 220: row 0 ends at 60, row 4 starts at 220.
    expect(visibleRange(100, ROWS, 60, 160, 0)).toMatchObject({ first: 1, end: 4, offsetTop: 70 });
    // From 61 to 221: rows 1 to 4.
    expect(visibleRange(100, ROWS, 61, 160, 0)).toMatchObject({ first: 1, end: 5 });
    // From 112 to 118, within the gap after row 1: nothing in view.
    const inGap = visibleRange(100, ROWS, 112, 6, 0);
    expect(inGap.end - inGap.first).toBe(0);
  });

  it('adds whole rows of overscan, clamped to the list', () => {
    expect(visibleRange(100, ROWS, 520, 200, 2)).toMatchObject({
      first: 8,
      end: 16,
      offsetTop: 420,
    });
    expect(visibleRange(100, ROWS, 0, 200, 5)).toMatchObject({ first: 0, end: 9 });
    expect(visibleRange(5, ROWS, 0, 1000, 5)).toMatchObject({ first: 0, end: 5 });
  });

  it('renders whole rows of a grid', () => {
    // Rows 2 and 3 (items 6 to 11) are in view from 120 to 210.
    expect(visibleRange(100, GRID, 120, 90, 0)).toMatchObject({
      first: 6,
      end: 12,
      offsetTop: 120,
    });
    // The last row is partly filled.
    expect(visibleRange(10, GRID, 0, 1000, 0)).toMatchObject({ first: 0, end: 10 });
    // Scrolled to the bottom (140 to 240): rows 2 and 3.
    expect(visibleRange(10, GRID, 1000, 100, 0)).toMatchObject({ first: 6, end: 10 });
  });

  it('clamps a negative or too large scroll position', () => {
    expect(visibleRange(100, ROWS, -500, 200, 0)).toEqual(visibleRange(100, ROWS, 0, 200, 0));
    const bottom = visibleRange(100, ROWS, 1e9, 200, 0);
    expect(bottom).toEqual(visibleRange(100, ROWS, 5040 - 200, 200, 0));
    expect(bottom).toMatchObject({ first: 96, end: 100 });
    // A list shorter than the view stays at the top.
    expect(visibleRange(3, ROWS, 300, 1000, 0)).toMatchObject({ first: 0, end: 3, offsetTop: 20 });
  });

  it('places the first rendered row where its top is', () => {
    for (const scrollTop of [0, 33, 250, 1234, 4000]) {
      const range = visibleRange(100, GRID, scrollTop, 300, 1);
      expect(range.first % 3).toBe(0);
      expect(range.offsetTop).toBe(20 + (range.first / 3) * 50);
    }
  });
});

describe('scrolling to reveal an item', () => {
  it('keeps the position when the item is already in view', () => {
    expect(scrollToReveal(2, ROWS, 0, 200)).toBe(0);
    // Row 3 spans 170 to 210: fully in view from 10 to 210.
    expect(scrollToReveal(3, ROWS, 10, 200)).toBe(10);
  });

  it('scrolls up to the top of an item above the view', () => {
    expect(scrollToReveal(1, ROWS, 100, 200)).toBe(70);
    expect(scrollToReveal(0, ROWS, 100, 200)).toBe(20);
  });

  it('scrolls down just enough for an item below the view', () => {
    // Row 10 spans 520 to 560.
    expect(scrollToReveal(10, ROWS, 0, 200)).toBe(360);
    expect(scrollToReveal(4, ROWS, 0, 200)).toBe(60);
  });

  it('finds the row of a grid item', () => {
    expect(scrollToReveal(2, GRID, 0, 100)).toBe(0);
    // Items 6 to 8 are in row 2 (120 to 160), 9 to 11 in row 3 (170 to 210).
    expect(scrollToReveal(7, GRID, 0, 100)).toBe(60);
    expect(scrollToReveal(11, GRID, 0, 100)).toBe(110);
  });

  it('aligns an item taller than the view to its top', () => {
    const tall: ListGeometry = { ...ROWS, rowHeight: 300 };
    // Row 2 spans 640 to 940.
    expect(scrollToReveal(2, tall, 0, 200)).toBe(640);
    expect(scrollToReveal(2, tall, 1000, 200)).toBe(640);
  });
});
