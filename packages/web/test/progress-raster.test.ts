/**
 * The pie's pixels: an edge that is a ramp of alpha, the covered area that of the shape, the
 * straight edges of a sector where the angles say, and the same input giving the same bytes.
 */
import { describe, expect, it } from 'vitest';
import { disk, rasterize, ring, sector, union } from '../src/render/hud/progress-raster.ts';
import type { Paint } from '../src/render/hud/progress-raster.ts';

const WHITE: Paint = { color: 0xffffff, alpha: 1 };

function pixelsOf(shape: ReturnType<typeof disk>, size: number, paint = WHITE): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  rasterize(pixels, size, shape, paint);
  return pixels;
}

/** The alpha channel of a square raster as rows. */
function alphaRows(pixels: Uint8Array, size: number): number[][] {
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, column) => pixels[(row * size + column) * 4 + 3]!),
  );
}

const sum = (rows: number[][]): number => rows.flat().reduce((a, b) => a + b, 0) / 255;

describe('a disk', () => {
  it('has an edge of intermediate alpha, not a staircase of full and empty texels', () => {
    const size = 64;
    const rows = alphaRows(pixelsOf(disk(28.37), size), size);
    const partial = rows.flat().filter((alpha) => alpha > 0 && alpha < 255);
    // Around the circle, one texel wide: about its circumference in texels.
    expect(partial.length).toBeGreaterThan(2 * Math.PI * 28 * 0.8);
    // Many different levels, as an edge at every angle gives.
    expect(new Set(partial).size).toBeGreaterThan(8);
    expect(rows[32]![32]).toBe(255);
    expect(rows[0]![0]).toBe(0);
  });

  it('covers the area of the shape to within a percent', () => {
    const size = 128;
    for (const radius of [20.3, 41.7, 59.1]) {
      const area = sum(alphaRows(pixelsOf(disk(radius), size), size));
      expect(Math.abs(area / (Math.PI * radius * radius) - 1)).toBeLessThan(0.01);
    }
  });

  it('is symmetric about its centre', () => {
    const size = 64;
    const rows = alphaRows(pixelsOf(disk(25.5), size), size);
    for (let row = 0; row < size; row++) {
      for (let column = 0; column < size; column++) {
        expect(rows[row]![column]).toBe(rows[size - 1 - row]![size - 1 - column]);
        expect(rows[row]![column]).toBe(rows[column]![row]);
      }
    }
  });
});

describe('a ring with a dot', () => {
  it('is empty between the dot and the ring, and full on the band', () => {
    const size = 80;
    const rows = alphaRows(pixelsOf(union(ring(30, 4), disk(3)), size), size);
    const middle = size / 2;
    // The centre (the dot), the gap, then the band 26..30 texels out on the row through the centre.
    expect(rows[middle]![middle]).toBe(255);
    expect(rows[middle]![middle + 12]).toBe(0);
    expect(rows[middle]![middle + 28]).toBe(255);
    expect(rows[middle]![middle + 33]).toBe(0);
  });
});

describe('a sector', () => {
  const size = 96;
  const radius = 44;
  const quarter = Math.PI / 2;

  it('covers the area of its angle', () => {
    for (const [start, end] of [
      [0, quarter],
      [0, 1.3],
      [0, 4.1],
      [1.1, 2 * Math.PI],
      [2.2, 2 * Math.PI],
    ] as const) {
      const area = sum(alphaRows(pixelsOf(sector(radius, start, end), size), size));
      const wanted = ((end - start) / 2) * radius * radius;
      expect(Math.abs(area / wanted - 1), `${start}..${end}`).toBeLessThan(0.02);
    }
  });

  it('puts a quarter from 12 o’clock in the upper right, with straight edges up and right', () => {
    const rows = alphaRows(pixelsOf(sector(radius, 0, quarter), size), size);
    const centre = size / 2;
    expect(rows[centre - 20]![centre + 20]).toBe(255);
    expect(rows[centre + 20]![centre + 20]).toBe(0);
    expect(rows[centre - 20]![centre - 20]).toBe(0);
    expect(rows[centre + 20]![centre - 20]).toBe(0);
    // The straight edges are smooth too: along a slanted one, many levels.
    const slanted = alphaRows(pixelsOf(sector(radius, 0, 0.5), size), size)
      .flat()
      .filter((alpha) => alpha > 0 && alpha < 255);
    expect(new Set(slanted).size).toBeGreaterThan(30);
  });

  it('is the whole disk for a full turn and nothing for no sweep', () => {
    const full = pixelsOf(sector(radius, 0, 2 * Math.PI), size);
    expect(Array.from(full)).toEqual(Array.from(pixelsOf(disk(radius), size)));
    expect(sum(alphaRows(pixelsOf(sector(radius, 1, 1), size), size))).toBe(0);
  });

  it('is a pair of complementary sectors that add up to the disk', () => {
    const a = alphaRows(pixelsOf(sector(radius, 0, 2), size), size);
    const b = alphaRows(pixelsOf(sector(radius, 2, 2 * Math.PI), size), size);
    const whole = alphaRows(pixelsOf(disk(radius), size), size);
    for (let row = 0; row < size; row++) {
      for (let column = 0; column < size; column++) {
        // Where one is full the other is empty; on the shared edge the two add to about full.
        const total = a[row]![column]! + b[row]![column]!;
        expect(Math.abs(total - whole[row]![column]!)).toBeLessThanOrEqual(
          // Near the centre, where the edges meet, the soft corner is a hair off.
          Math.hypot(row - size / 2, column - size / 2) < 3 ? 255 : 40,
        );
      }
    }
  });
});

describe('rasterize', () => {
  it('writes premultiplied colour and the paint’s alpha', () => {
    const pixels = pixelsOf(disk(5), 16, { color: 0xc7ff2f, alpha: 153 / 255 });
    const at = (8 * 16 + 8) * 4;
    expect(pixels[at + 3]).toBe(153);
    expect(pixels[at]).toBe(Math.round(0xc7 * (153 / 255)));
    expect(pixels[at + 1]).toBe(Math.round(0xff * (153 / 255)));
    expect(pixels[at + 2]).toBe(Math.round(0x2f * (153 / 255)));
  });

  it('gives the same bytes for the same input', () => {
    const shape = () => sector(30.5, 0.7, 4.4);
    expect(Array.from(pixelsOf(shape(), 80))).toEqual(Array.from(pixelsOf(shape(), 80)));
  });
});
