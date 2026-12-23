/** Snapping a box to the frame, the safe areas and the other boxes. */
import { describe, expect, it } from 'vitest';
import { REFERENCE_FRAMES } from '@ord/core';
import { scaledTo } from '../src/studio/monitor/monitor-gesture.ts';
import type { PickTarget } from '../src/studio/monitor/monitor-pick.ts';
import { sizeClip } from '../src/studio/monitor/monitor-sessions.ts';
import { invert } from '../src/geometry/affine.ts';
import { SAFE_AREAS, frameLines, safeRect, snapLines, snapMove } from '../src/geometry/snapping.ts';

const { horizontal } = REFERENCE_FRAMES;
const LINES = frameLines('horizontal', null);

describe('snapping', () => {
  it('pulls an edge or the centre onto the frame, a safe area or another element', () => {
    const lines = snapLines([{ x: 1000, y: 500, width: 100, height: 50 }], LINES);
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
    const free = snapMove({ x: 300, y: 300, width: 33, height: 33 }, LINES);
    expect(free.rect).toEqual({ x: 300, y: 300, width: 33, height: 33 });
    expect(free.guides).toEqual([]);
  });

  describe('to the left edge of a platform’s buttons', () => {
    const lines = frameLines('vertical', {
      top: 200,
      bottom: 300,
      left: 50,
      right: 50,
      buttons: { left: 900, top: 1000, bottom: 1800 },
    });
    /** Where the right edge of a box from `top` to `bottom` ends up that was dragged to x 906. */
    const landsAt = (top: number, bottom: number): number => {
      const box = { x: 606, y: top, width: 300, height: bottom - top };
      const { rect, guides } = snapMove(box, lines);
      expect(guides.some(({ axis, at }) => axis === 'x' && at === 900)).toBe(rect.x === 600);
      return rect.x + rect.width;
    };

    it('pulls a box that reaches into their height', () => {
      expect(landsAt(850, 1001)).toBe(900);
      expect(landsAt(1100, 1200)).toBe(900);
      expect(landsAt(1799, 1870)).toBe(900);
      expect(landsAt(700, 1870)).toBe(900);
    });

    it('leaves a box above or below them', () => {
      expect(landsAt(850, 1000)).toBe(906);
      expect(landsAt(1800, 1870)).toBe(906);
    });

    it('goes by the height the box snapped to', () => {
      const other = snapLines([{ x: 0, y: 0, width: 20, height: 1000 }], lines);
      const dragged = { x: 606, y: 850, width: 300, height: 154 };
      expect(snapMove(dragged, other).rect).toMatchObject({ x: 606, y: 846 });
    });

    it('pulls a corner that scales a box into their height, not one that stays above', () => {
      const scaled = (top: number, bottom: number) => {
        const box = { x: 500, y: top, width: 200, height: bottom - top };
        const factor = 406 / 200;
        return scaledTo({ x: 500, y: top }, { x: 700, y: bottom }, factor, lines, box).factor;
      };
      expect(scaled(900, 960)).toBe(2);
      expect(scaled(800, 860)).toBe(406 / 200);
      // Its bottom is at 1001 under the pointer, and at 999.6 with the corner on the line.
      expect(scaled(908, 953.8)).toBe(406 / 200);
    });

    it('pulls the corner that sizes a box by the height of the whole box', () => {
      const cornerAt = (top: number, bottom: number, scale: number): number => {
        const box = { x: 500, y: 0, width: 200, height: 60 };
        const map = { a: scale, b: 0, c: 0, d: scale, tx: 500 - 500 * scale, ty: top };
        const target = {
          clipId: 'sized',
          name: 'Sized',
          kind: 'element',
          quad: [],
          box,
          map,
          inverse: invert(map),
        } as unknown as PickTarget;
        const session = sizeClip([target], 'sized', 0, { x: 0, y: 0 }, lines)!;
        const pointer = { x: 906 - (500 + 200 * scale), y: bottom - (top + 60 * scale) };
        const { edit } = session.edit(pointer, true);
        const { drag } = edit as { drag: { delta: [number, number] } };
        return 500 + (200 + drag.delta[0]) * scale;
      };
      expect(cornerAt(900, 1100, 1)).toBeCloseTo(900, 1);
      expect(cornerAt(900, 1100, 2)).toBeCloseTo(900, 1);
      expect(cornerAt(1700, 1880, 1)).toBeCloseTo(900, 1);
      expect(cornerAt(700, 900, 1)).toBeCloseTo(906, 1);
    });

    it('is no line of a horizontal frame', () => {
      const box = { x: 606, y: 700, width: 300, height: 90 };
      expect(snapMove(box, LINES).rect.x).toBe(606);
    });
  });

  it('has the edges and the middle of a vertical frame', () => {
    const lines = frameLines('vertical', null);
    expect(lines.x.slice(0, 3)).toEqual([0, 540, 1080]);
    expect(lines.y.slice(0, 3)).toEqual([0, 960, 1920]);
    const centred = snapMove({ x: 443, y: 905, width: 200, height: 100 }, lines);
    expect(centred.rect).toMatchObject({ x: 440, y: 910 });
    expect(centred.guides).toEqual([
      { axis: 'x', at: 540 },
      { axis: 'y', at: 960 },
    ]);
  });
});
