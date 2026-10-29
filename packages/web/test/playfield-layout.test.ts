/**
 * The playfield placed by the layout's rectangle: stable's place without one (or with stable's
 * own rectangle), and moved and scaled with one, the HUD staying with the frame.
 */
import { describe, expect, it } from 'vitest';
import { OUTPUT_RESOLUTIONS } from '@ord/core';
import { computeLayout } from '../src/render/layout.ts';

describe('the playfield placed by the layout', () => {
  it("is stable's without a rectangle, and the same with stable's own rectangle", () => {
    const stable = { x: 384, y: 126, width: 1152, height: 864 };
    for (const { width, height } of OUTPUT_RESOLUTIONS) {
      const plain = computeLayout(width, height);
      const placed = computeLayout(width, height, stable);
      for (const key of ['scale', 'playfieldX', 'playfieldY', 'virtualX', 'virtualY'] as const) {
        expect(placed[key]).toBeCloseTo(plain[key], 9);
      }
      expect(placed.skinScale).toBe(plain.skinScale);
    }
    expect(computeLayout(1920, 1080, null)).toEqual(computeLayout(1920, 1080));
  });

  it('moves and scales the playfield, leaving the HUD with the frame', () => {
    const layout = computeLayout(1280, 720, { x: 960, y: 270, width: 768, height: 576 });
    const s = 720 / 1080;
    expect(layout.scale).toBeCloseTo((768 * s) / 512, 9);
    expect(layout.playfieldX).toBeCloseTo(960 * s, 9);
    expect(layout.playfieldY).toBeCloseTo(270 * s, 9);
    expect(layout.virtualX).toBeCloseTo(960 * s - 64 * layout.scale, 9);
    expect(layout.virtualY).toBeCloseTo(270 * s - 56 * layout.scale, 9);
    expect(layout.skinScale).toBe(computeLayout(1280, 720).skinScale);
  });
});
