import { describe, expect, it } from 'vitest';
import { HORIZONTAL_PLAYFIELD } from '@ord/core/edit';
import { frameDuration, frameIndex, sourceFrameDuration } from '../src/render/animation.ts';
import { cursorSizeFor } from '../src/render/cursor.ts';
import { glyphSuffix, layoutGlyphs } from '../src/render/font-layout.ts';
import {
  computeLayout,
  coverFit,
  fitFrame,
  osuToScreenX,
  osuToScreenY,
  playfieldBox,
} from '../src/render/layout.ts';
import { aliveRange, createLifetimeWindows, isAlive } from '../src/render/lifetime.ts';
import {
  BODY_TRACK_START,
  buildSliderBodyGeometry,
  trackInnerColour,
  trackOuterColour,
} from '../src/render/slider-geometry.ts';

describe('layout', () => {
  it('scales the 640x480 virtual screen to the height and centres it (16:9)', () => {
    const layout = computeLayout(1280, 720);
    expect(layout.scale).toBe(1.5);
    expect(layout.skinScale).toBeCloseTo(720 / 768);
    expect(layout.virtualX).toBe(160);
    expect(layout.virtualY).toBe(0);
    // Playfield: centred horizontally, 48 + 8 virtual pixels from the top.
    expect(layout.playfieldX).toBe(160 + 64 * 1.5);
    expect(layout.playfieldY).toBe(56 * 1.5);
    expect(osuToScreenX(layout, 256)).toBe(640);
    expect(osuToScreenY(layout, 192)).toBe((240 + 8) * 1.5);
  });

  it('fills a 4:3 viewport exactly', () => {
    const layout = computeLayout(1024, 768);
    expect(layout.scale).toBe(1.6);
    expect(layout.skinScale).toBe(1);
    expect(layout.virtualX).toBe(0);
    expect(osuToScreenX(layout, 0)).toBeCloseTo(102.4);
    expect(osuToScreenY(layout, 384)).toBeCloseTo((48 + 8 + 384) * 1.6);
  });

  it('fits the virtual screen into a viewport narrower than 4:3, centred vertically', () => {
    const layout = computeLayout(480, 900);
    expect(layout.scale).toBe(0.75);
    expect(layout.virtualX).toBe(0);
    expect(layout.virtualY).toBe((900 - 360) / 2);
    expect(layout.skinScale).toBeCloseTo((0.75 * 480) / 768);
    // The whole playfield is inside the viewport.
    expect(osuToScreenX(layout, 0)).toBe(64 * 0.75);
    expect(osuToScreenX(layout, 512)).toBe(480 - 64 * 0.75);
    expect(osuToScreenY(layout, 0)).toBe(270 + 56 * 0.75);
    expect(osuToScreenY(layout, 384)).toBeLessThan(900);
  });

  it('never crops the virtual screen, whatever the aspect ratio', () => {
    for (const [width, height] of [
      [500, 900],
      [640, 480],
      [1280, 720],
      [3440, 1440],
      [300, 300],
    ] as const) {
      const layout = computeLayout(width, height);
      expect(layout.virtualX).toBeGreaterThanOrEqual(0);
      expect(layout.virtualY).toBeGreaterThanOrEqual(0);
      expect(layout.virtualX + 640 * layout.scale).toBeLessThanOrEqual(width + 1e-9);
      expect(layout.virtualY + 480 * layout.scale).toBeLessThanOrEqual(height + 1e-9);
      // Touching at least one pair of edges.
      expect(Math.min(layout.virtualX, layout.virtualY)).toBeCloseTo(0);
    }
  });

  it('places the playfield in the 1920x1080 output frame as stable does at 16:9', () => {
    const layout = computeLayout(1920, 1080);
    // 640x480 scaled to the full height (2.25x) and centred: 240 px either side.
    expect(layout.scale).toBe(2.25);
    expect(layout.virtualX).toBe(240);
    expect(layout.virtualY).toBe(0);
    expect(layout.skinScale).toBeCloseTo(1080 / 768);
    // The 512x384 playfield: 64 virtual pixels in from the sides, 48 + 8 from the top.
    expect(osuToScreenX(layout, 0)).toBe(384);
    expect(osuToScreenX(layout, 512)).toBe(1536);
    expect(osuToScreenY(layout, 0)).toBe(126);
    expect(osuToScreenY(layout, 384)).toBe(990);
  });

  it('puts the playfield of a horizontal frame where a layout made smaller takes it from', () => {
    expect(playfieldBox(computeLayout(1920, 1080))).toEqual(HORIZONTAL_PLAYFIELD);
  });

  it('fits the virtual screen into the width of a vertical frame, in its middle', () => {
    const layout = computeLayout(1080, 1920);
    expect(layout.scale).toBe(1080 / 640);
    expect(playfieldBox(layout)).toEqual({ x: 108, y: 649.5, width: 864, height: 648 });
    // The same place in the reference frame, whatever the size.
    const small = playfieldBox(computeLayout(720, 1280));
    expect(small.x).toBeCloseTo(108, 9);
    expect(small.y).toBeCloseTo(649.5, 9);
    expect(small.width).toBeCloseTo(864, 9);
    expect(small.height).toBeCloseTo(648, 9);
  });

  it('places a play in the box given in a vertical frame', () => {
    const box = { x: 40, y: 200, width: 1000, height: 750 };
    expect(playfieldBox(computeLayout(1080, 1920, box))).toEqual(box);
    const layout = computeLayout(720, 1280, box);
    expect(osuToScreenX(layout, 0)).toBeCloseTo((40 * 2) / 3, 9);
    expect(osuToScreenY(layout, 0)).toBeCloseTo((200 * 2) / 3, 9);
  });

  it('covers the viewport with the background, centred', () => {
    const wide = coverFit(computeLayout(1280, 720), 1000, 1000);
    expect(wide.scale).toBeCloseTo(1.28);
    expect(wide.x).toBeCloseTo(0);
    expect(wide.y).toBeCloseTo((720 - 1280) / 2);
    const tall = coverFit(computeLayout(400, 800), 1600, 800);
    expect(tall.scale).toBe(1);
    expect(tall.x).toBe(-600);
    expect(tall.y).toBe(0);
  });
});

describe('cursor size', () => {
  it('is the option alone without the automatic cursor size', () => {
    expect(cursorSizeFor(1.5, false, 7)).toBe(1.5);
  });

  it("scales the option by the circle size's factor with it", () => {
    expect(cursorSizeFor(1, true, 4)).toBeCloseTo(1, 10);
    expect(cursorSizeFor(1.5, true, 7)).toBeCloseTo(1.5 * 0.58, 10);
    // HR's CS 5.2 (from 4) gives a smaller cursor than the beatmap's own CS.
    expect(cursorSizeFor(1, true, 5.2)).toBeLessThan(cursorSizeFor(1, true, 4));
  });
});

describe('animation frames', () => {
  it('plays all frames in one second by default', () => {
    expect(frameDuration(10, -1)).toBe(100);
    expect(frameDuration(2, -1)).toBe(500);
    expect(frameDuration(0, -1)).toBe(1000);
  });

  it('uses AnimationFramerate when positive', () => {
    expect(frameDuration(10, 60)).toBeCloseTo(1000 / 60);
    expect(frameDuration(10, 0)).toBe(100);
  });

  it("lasts a second from the beatmap's folder, whatever the skin's frame rate", () => {
    expect(sourceFrameDuration(4, 60, 'beatmap')).toBe(250);
    expect(sourceFrameDuration(4, 60, 'skin')).toBeCloseTo(1000 / 60);
    expect(sourceFrameDuration(4, 60, 'fallback')).toBeCloseTo(1000 / 60);
    expect(sourceFrameDuration(0, -1, undefined)).toBe(1000);
  });

  it('holds the last frame of a one-shot animation', () => {
    expect(frameIndex(-5, 4, 100, false)).toBe(0);
    expect(frameIndex(0, 4, 100, false)).toBe(0);
    expect(frameIndex(99, 4, 100, false)).toBe(0);
    expect(frameIndex(100, 4, 100, false)).toBe(1);
    expect(frameIndex(399, 4, 100, false)).toBe(3);
    expect(frameIndex(5000, 4, 100, false)).toBe(3);
  });

  it('wraps a looping animation', () => {
    expect(frameIndex(400, 4, 100, true)).toBe(0);
    expect(frameIndex(950, 4, 100, true)).toBe(1);
  });

  it('is frame 0 for single-frame or empty animations', () => {
    expect(frameIndex(1234, 1, 100, true)).toBe(0);
    expect(frameIndex(1234, 0, 100, true)).toBe(0);
  });
});

describe('font layout', () => {
  it('maps characters to file name suffixes', () => {
    expect(glyphSuffix('7')).toBe('7');
    expect(glyphSuffix(',')).toBe('comma');
    expect(glyphSuffix('.')).toBe('dot');
    expect(glyphSuffix('%')).toBe('percent');
    expect(glyphSuffix('x')).toBe('x');
    expect(glyphSuffix('a')).toBeNull();
  });

  it('pulls glyphs together by a positive overlap, between glyphs only', () => {
    const xs: number[] = [];
    expect(layoutGlyphs([41, 41, 41], 3, 6, xs)).toBe(41 * 3 - 12);
    expect(xs.slice(0, 3)).toEqual([0, 35, 70]);
  });

  it('spreads glyphs with a negative overlap', () => {
    const xs: number[] = [];
    expect(layoutGlyphs([10, 20], 2, -2, xs)).toBe(32);
    expect(xs.slice(0, 2)).toEqual([0, 12]);
  });

  it('handles one glyph and no glyphs', () => {
    const xs: number[] = [];
    expect(layoutGlyphs([25], 1, 5, xs)).toBe(25);
    expect(layoutGlyphs([], 0, 5, xs)).toBe(0);
  });

  it('centres fixed-width digits in their cells and leaves punctuation alone', () => {
    const xs: number[] = [];
    // "1.5" with a narrow 1: digits get 30 wide cells, the dot keeps its 10.
    const width = layoutGlyphs([20, 10, 30], 3, 0, xs, 30, [true, false, true]);
    expect(width).toBe(70);
    expect(xs.slice(0, 3)).toEqual([5, 30, 40]);
  });

  it('only uses `count` entries of reused arrays', () => {
    const xs = [9, 9, 9];
    expect(layoutGlyphs([10, 10, 99], 2, 0, xs)).toBe(20);
    expect(xs).toEqual([0, 10, 9]);
  });
});

describe('lifetime windows', () => {
  // Object 1 is long (a slider/spinner) and outlives objects 2 and 3.
  const windows = createLifetimeWindows(
    new Float64Array([0, 100, 200, 300, 1000]),
    new Float64Array([50, 900, 250, 350, 1100]),
  );
  const alive = (time: number): number[] => {
    const range = aliveRange(windows, time, { lo: 0, hi: 0 });
    const result: number[] = [];
    for (let i = range.lo; i < range.hi; i++) if (isAlive(windows, i, time)) result.push(i);
    return result;
  };
  const bruteForce = (time: number): number[] =>
    [0, 1, 2, 3, 4].filter((i) => isAlive(windows, i, time));

  it('finds exactly the alive objects at any time', () => {
    for (let time = -50; time <= 1200; time += 25) {
      expect(alive(time), `time ${time}`).toEqual(bruteForce(time));
    }
  });

  it('keeps a long object alive after later short ones ended', () => {
    expect(alive(500)).toEqual([1]);
    expect(alive(225)).toEqual([1, 2]);
  });

  it('is empty before the first and after the last window', () => {
    expect(alive(-1)).toEqual([]);
    expect(alive(1101)).toEqual([]);
    expect(alive(950)).toEqual([]);
  });

  it('includes both ends of a window', () => {
    expect(alive(0)).toEqual([0]);
    expect(alive(50)).toEqual([0]);
  });

  it('never reports a window with an end of -Infinity', () => {
    const sparse = createLifetimeWindows(
      new Float64Array([0, 10, 20]),
      new Float64Array([100, Number.NEGATIVE_INFINITY, 100]),
    );
    const range = aliveRange(sparse, 50, { lo: 0, hi: 0 });
    const result: number[] = [];
    for (let i = range.lo; i < range.hi; i++) if (isAlive(sparse, i, 50)) result.push(i);
    expect(result).toEqual([0, 2]);
  });

  it('repairs starts that are out of order by widening earlier windows', () => {
    const repaired = createLifetimeWindows(
      new Float64Array([0, 500, 300]),
      new Float64Array([100, 900, 900]),
    );
    expect([...repaired.starts]).toEqual([0, 300, 300]);
    const range = aliveRange(repaired, 350, { lo: 0, hi: 0 });
    expect(range.lo).toBeLessThanOrEqual(1);
    expect(range.hi).toBe(3);
  });
});

describe('slider body geometry', () => {
  const radius = 10;

  /** Distance from a point to the polyline. */
  function distanceToPath(points: { x: number; y: number }[], x: number, y: number): number {
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lengthSq = dx * dx + dy * dy;
      const t =
        lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / lengthSq));
      best = Math.min(best, Math.hypot(x - a.x - dx * t, y - a.y - dy * t));
    }
    return best;
  }

  /** Largest nearness over all triangles covering the point: what MAX blending leaves in the texture. */
  function sample(
    geometry: ReturnType<typeof buildSliderBodyGeometry>,
    x: number,
    y: number,
  ): number {
    let best = 0;
    const { positions, nearness, indices } = geometry;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
      const ax = positions[a * 2]!;
      const ay = positions[a * 2 + 1]!;
      const bx = positions[b * 2]!;
      const by = positions[b * 2 + 1]!;
      const cx = positions[c * 2]!;
      const cy = positions[c * 2 + 1]!;
      const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(det) < 1e-9) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det;
      const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det;
      const w = 1 - u - v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      best = Math.max(best, u * nearness[a]! + v * nearness[b]! + w * nearness[c]!);
    }
    return best;
  }

  const paths = {
    line: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
    corner: [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 60 },
    ],
    hairpin: [
      { x: 0, y: 0 },
      { x: 80, y: 0 },
      { x: 0, y: 8 },
    ],
    crossing: [
      { x: 0, y: 0 },
      { x: 80, y: 0 },
      { x: 80, y: 50 },
      { x: 40, y: 50 },
      { x: 40, y: -40 },
    ],
  };

  it('has consistent buffers and valid indices', () => {
    for (const points of Object.values(paths)) {
      const geometry = buildSliderBodyGeometry(points, radius);
      const vertexCount = geometry.nearness.length;
      expect(geometry.positions.length).toBe(vertexCount * 2);
      expect(geometry.indices.length % 3).toBe(0);
      expect(Math.max(...geometry.indices)).toBeLessThan(vertexCount);
    }
  });

  it('puts every vertex either on the path (nearness 1) or on the outline (nearness 0)', () => {
    for (const points of Object.values(paths)) {
      const geometry = buildSliderBodyGeometry(points, radius);
      for (let i = 0; i < geometry.nearness.length; i++) {
        const x = geometry.positions[i * 2]!;
        const y = geometry.positions[i * 2 + 1]!;
        const value = geometry.nearness[i]!;
        expect([0, 1]).toContain(value);
        // Outline vertices are `radius` from their own segment or joint, so never further from the path.
        if (value === 1) expect(distanceToPath(points, x, y)).toBeCloseTo(0, 4);
        else expect(distanceToPath(points, x, y)).toBeLessThanOrEqual(radius + 1e-4);
      }
    }
  });

  it('reproduces the distance to the path everywhere, including joints, caps and crossings', () => {
    for (const [name, points] of Object.entries(paths)) {
      const geometry = buildSliderBodyGeometry(points, radius);
      for (let x = geometry.minX - 2; x <= geometry.maxX + 2; x += 3.7) {
        for (let y = geometry.minY - 2; y <= geometry.maxY + 2; y += 3.7) {
          const expected = Math.max(0, 1 - distanceToPath(points, x, y) / radius);
          // Fans approximate circles with chords: allow a small error.
          expect(sample(geometry, x, y), `${name} at ${x},${y}`).toBeCloseTo(expected, 1);
        }
      }
    }
  });

  it('bounds the body by the path grown by the radius', () => {
    const geometry = buildSliderBodyGeometry(paths.corner, radius);
    expect([geometry.minX, geometry.minY, geometry.maxX, geometry.maxY]).toEqual([
      -10, -10, 70, 70,
    ]);
  });

  it('draws a disc for a path without length and ignores repeated points', () => {
    const disc = buildSliderBodyGeometry(
      [
        { x: 5, y: 5 },
        { x: 5, y: 5 },
      ],
      radius,
    );
    expect(sample(disc, 5, 5)).toBeCloseTo(1);
    expect(sample(disc, 10, 5)).toBeCloseTo(0.5, 1);
    expect(sample(disc, 16, 5)).toBe(0);

    const plain = buildSliderBodyGeometry(paths.line, radius);
    const repeated = buildSliderBodyGeometry(
      [paths.line[0]!, paths.line[0]!, paths.line[1]!, paths.line[1]!],
      radius,
    );
    expect(repeated.indices.length).toBe(plain.indices.length);
  });

  it('rejects an empty path', () => {
    expect(() => buildSliderBodyGeometry([], radius)).toThrow();
  });

  it('derives the track gradient from the accent colour', () => {
    expect(BODY_TRACK_START).toBeGreaterThan(0.15);
    expect(BODY_TRACK_START).toBeLessThan(0.2);
    const outer = trackOuterColour({ r: 0.55, g: 1, b: 0 });
    expect(outer.r).toBeCloseTo(0.5);
    expect(outer.g).toBeCloseTo(1 / 1.1);
    const inner = trackInnerColour({ r: 0, g: 0.4, b: 1 });
    expect(inner.r).toBeCloseTo(0.25);
    expect(inner.g).toBeCloseTo(0.7);
    expect(inner.b).toBe(1);
  });
});

const FULL_HD = { width: 1920, height: 1080 };

describe('output frame fit', () => {
  it('fits the frame exactly into an area of the same aspect', () => {
    expect(fitFrame(1280, 720, FULL_HD)).toEqual({ width: 1280, height: 720, scale: 2 / 3 });
    expect(fitFrame(1920, 1080, FULL_HD)).toEqual({ width: 1920, height: 1080, scale: 1 });
  });

  it('pillarboxes a wider area and letterboxes a taller one', () => {
    // 1280 wide, 680 high (a window between two bars): 680 * 16 / 9 = 1208.9.
    expect(fitFrame(1280, 680, FULL_HD)).toEqual({
      width: 1209,
      height: 680,
      scale: 1209 / 1920,
    });
    // Very wide: 500 * 16 / 9 = 888.9.
    expect(fitFrame(3000, 500, FULL_HD)).toMatchObject({ width: 889, height: 500 });
    // Very tall: 400 * 9 / 16 = 225.
    expect(fitFrame(400, 2000, FULL_HD)).toEqual({
      width: 400,
      height: 225,
      scale: 400 / 1920,
    });
    // Fractional sizes are rounded down to whole pixels first.
    expect(fitFrame(1000.6, 700.3, FULL_HD)).toMatchObject({ width: 1000, height: 563 });
  });

  it('never collapses below one pixel', () => {
    expect(fitFrame(0, 0, FULL_HD)).toMatchObject({ width: 1, height: 1 });
    expect(fitFrame(1, 1, FULL_HD)).toMatchObject({ width: 1, height: 1 });
  });

  it('fits another frame size the same way', () => {
    expect(fitFrame(1920, 1080, { width: 1280, height: 720 })).toMatchObject({
      width: 1920,
      height: 1080,
      scale: 1.5,
    });
    // Upright: the height decides, 900 * 9 / 16 = 506.25.
    expect(fitFrame(1600, 900, { width: 1080, height: 1920 })).toEqual({
      width: 506,
      height: 900,
      scale: 506 / 1080,
    });
  });

  it('keeps the 16:9 aspect, stays inside the area and touches it', () => {
    for (let width = 50; width <= 4000; width += 97) {
      for (let height = 50; height <= 3000; height += 89) {
        const fit = fitFrame(width, height, FULL_HD);
        const where = `${width}x${height}`;
        expect(Math.abs(fit.width - (fit.height * 16) / 9), where).toBeLessThanOrEqual(1);
        expect(fit.width, where).toBeLessThanOrEqual(width);
        expect(fit.height, where).toBeLessThanOrEqual(height);
        expect(fit.width === width || fit.height === height, where).toBe(true);
        expect(fit.scale).toBe(fit.width / 1920);
      }
    }
  });
});
