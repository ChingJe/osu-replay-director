/**
 * Which shapes of a style pack are drawn smooth and what their picture is: the routing of a node,
 * the size of its picture and where the shape lies in it, the density, and the nine-slice of a
 * plain rounded box (what stays in the borders, and when a box is too small to be cut).
 */
import { describe, expect, it } from 'vitest';
import type { EllipseFrame, PolygonFrame, RectFrame } from '@ord/core';
import { axisPixels, shapePerUnit } from '../src/render/pack/pack-node-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';
import {
  MAX_TEXTURE_SIDE,
  densityOf,
  steppedPerUnit,
  fittedRadii,
  planShape,
  planSliced,
  rasterBorder,
  rasterEllipse,
  rasterPlate,
  rasterPolygon,
  rasterRect,
  slicedSize,
  wholePixels,
} from '../src/render/pack/shape-plan.ts';
import type { BoxShape, RasterShape } from '../src/render/pack/shape-plan.ts';

const RED = { kind: 'colour', r: 255, g: 0, b: 0, a: 1 } as const;
/** One device pixel to a pixel of the pack along each axis (1080p, nothing scaled). */
const ONE = { x: 1, y: 1 } as const;
const BLUE = { kind: 'colour', r: 0, g: 0, b: 255, a: 0.5 } as const;

function base() {
  return {
    id: null,
    x: 7,
    y: 9,
    originX: 0,
    originY: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blend: 'normal',
  } as const;
}

function rect(change: Partial<RectFrame> = {}): RectFrame {
  return {
    ...base(),
    type: 'rect',
    width: 40,
    height: 30,
    radius: [6, 6, 6, 6],
    fill: RED,
    stroke: null,
    shadow: null,
    ...change,
  };
}

function box(change: Partial<BoxShape> = {}): BoxShape {
  return {
    kind: 'box',
    width: 40,
    height: 30,
    radius: [6, 6, 6, 6],
    fill: RED,
    stroke: null,
    shadow: null,
    ...change,
  };
}

function polygon(change: Partial<PolygonFrame> = {}): PolygonFrame {
  return {
    ...base(),
    type: 'polygon',
    width: 50,
    height: 50,
    points: [0, 50, 50, 0, 50, 50],
    closed: true,
    fill: RED,
    stroke: null,
    ...change,
  };
}

describe('which shapes are drawn smooth', () => {
  it('leaves a rectangle with square corners to the Graphics, and takes one with any rounded corner', () => {
    expect(rasterRect(rect({ radius: [0, 0, 0, 0] }), ONE)).toBeNull();
    for (const at of [0, 1, 2, 3]) {
      const radius = [0, 0, 0, 0];
      radius[at] = 2;
      expect(
        rasterRect(rect({ radius: radius as unknown as RectFrame['radius'] }), ONE),
      ).not.toBeNull();
    }
  });

  it('takes the plate of a text by its radius', () => {
    const plate = { x: 0, y: 0, width: 20, height: 10, radius: 0, fill: RED, stroke: null };
    expect(rasterPlate(plate)).toBeNull();
    expect(rasterPlate({ ...plate, radius: 4 })).toMatchObject({
      kind: 'box',
      radius: [4, 4, 4, 4],
      shadow: null,
    });
  });

  it('takes the plate of a slanted text as one parallelogram, whatever its radius', () => {
    const plate = { x: 0, y: 0, width: 20, height: 10, radius: 0, fill: RED, stroke: null };
    expect(rasterPlate({ ...plate, slant: 4 })).toMatchObject({
      kind: 'polygon',
      width: 20,
      height: 10,
      closed: true,
      points: [4, 0, 20, 0, 16, 10, 0, 10],
    });
    expect(rasterPlate({ ...plate, radius: 3, slant: 4 })).toMatchObject({ kind: 'polygon' });
  });

  it('keeps the picture of a slanted plate with a stroke to the plate\u2019s own box', () => {
    const stroke = { width: 2, colour: RED } as const;
    const plate = { x: 0, y: 0, width: 20, height: 10, radius: 0, fill: RED, slant: 4 };
    const stroked = planShape(rasterPlate({ ...plate, stroke })!, 1);
    // The stroke is inside the outline: the box and one texel each side, as a box's is.
    expect([stroked.width, stroked.height]).toEqual([22, 12]);
    expect(stroked.shape).toMatchObject({ slant: 4, points: [4, 0, 20, 0, 16, 10, 0, 10] });
    expect(planShape(rasterPlate({ ...plate, stroke: null })!, 1).key).not.toBe(stroked.key);
  });

  it('takes every ellipse and polygon that draws something', () => {
    const ellipse: EllipseFrame = {
      ...base(),
      type: 'ellipse',
      width: 20,
      height: 20,
      fill: RED,
      stroke: null,
    };
    expect(rasterEllipse(ellipse)).not.toBeNull();
    expect(rasterEllipse({ ...ellipse, fill: null })).toBeNull();
    expect(rasterPolygon(polygon())).not.toBeNull();
    expect(rasterPolygon(polygon({ points: [1, 2] }))).toBeNull();
  });

  it('leaves out what draws nothing', () => {
    expect(rasterRect(rect({ fill: null }), ONE)).toBeNull();
    // A clear fill is nothing, with no line and no shadow to show.
    const clear = { ...RED, a: 0 };
    expect(rasterRect(rect({ fill: clear }), ONE)).toBeNull();
    expect(
      rasterRect(rect({ fill: clear, stroke: { width: 2, colour: RED } }), ONE),
    ).not.toBeNull();
    expect(
      rasterRect(
        rect({ fill: clear, shadow: { x: 0, y: 2, blur: 4, colour: { ...RED, a: 0.5 } } }),
        ONE,
      ),
    ).not.toBeNull();
    expect(rasterPolygon(polygon({ fill: clear }))).toBeNull();
    // The fill of a polygon that is not closed is not drawn.
    expect(rasterPolygon(polygon({ closed: false }))).toBeNull();
    expect(
      rasterPolygon(polygon({ closed: false, fill: null, stroke: { width: 2, colour: RED } })),
    ).not.toBeNull();
    expect(rasterRect(rect({ fill: null, stroke: { width: 2, colour: RED } }), ONE)).not.toBeNull();
  });

  it('is a picture of the shape’s own properties alone, not of where it is', () => {
    const a = rasterRect(rect({ x: 0, y: 0 }), ONE)!;
    const b = rasterRect(rect({ x: 500, y: 300, opacity: 0.3, rotation: 20 }), ONE)!;
    expect(planShape(a, 1).key).toBe(planShape(b, 1).key);
  });
});

describe('a rectangle with square corners that does not land on whole device pixels', () => {
  const square = (change: Partial<RectFrame> = {}): RectFrame =>
    rect({ radius: [0, 0, 0, 0], ...change });
  const at = (perUnit: number) => ({ x: perUnit, y: perUnit });
  const SEPARATOR = { width: 1, height: 400 } as const;

  it('tells a whole number of device pixels from a part of one, with room for rounding', () => {
    expect(wholePixels(300, 2 / 3)).toBe(true);
    expect(wholePixels(1, 2 / 3)).toBe(false);
    expect(wholePixels(3, 4 / 3)).toBe(true);
    expect(wholePixels(1, 4 / 3)).toBe(false);
    expect(wholePixels(0.5, 2)).toBe(true);
    expect(wholePixels(0.25, 2)).toBe(false);
    expect(wholePixels(0, 2 / 3)).toBe(true);
    // A size worked out by an expression may miss a whole number by the last bits of a float.
    expect(wholePixels(0.1 + 0.2, 10)).toBe(true);
    expect(wholePixels(200.0001, 1)).toBe(false);
  });

  it('stays a Graphics when its size is a whole number of device pixels along both axes', () => {
    for (const perUnit of [1, 2 / 3, 4 / 3, 2]) {
      expect(rasterRect(square({ width: 300, height: 600 }), at(perUnit))).toBeNull();
    }
    // 300 × 2/3 is 200 device pixels: whole, as at 1080p.
    expect(rasterRect(square({ width: 300, height: 30 }), at(2 / 3))).toBeNull();
    expect(rasterRect(square({ width: 1, height: 400 }), at(1))).toBeNull();
    expect(rasterRect(square({ width: 1, height: 400 }), at(2))).toBeNull();
  });

  it('is drawn smooth when either side is a part of a device pixel off a whole number', () => {
    // A 1 px separator at 720p is 0.667 device pixels wide.
    expect(rasterRect(square(SEPARATOR), at(2 / 3))).toMatchObject({
      kind: 'box',
      width: 1,
      height: 400,
      radius: [0, 0, 0, 0],
      fill: RED,
      stroke: null,
      shadow: null,
    });
    expect(rasterRect(square(SEPARATOR), at(4 / 3))).not.toBeNull();
    // Along one axis is enough: 30 × 4/3 is 40, but 401 × 4/3 is not whole.
    expect(rasterRect(square({ width: 30, height: 401 }), at(4 / 3))).not.toBeNull();
    expect(rasterRect(square({ width: 30.5, height: 30 }), at(1))).not.toBeNull();
    // Each axis by its own pixels: the width is whole across, the height is not down.
    expect(rasterRect(square({ width: 1, height: 1 }), { x: 1, y: 2 / 3 })).not.toBeNull();
    expect(rasterRect(square({ width: 1, height: 3 }), { x: 1, y: 2 / 3 })).toBeNull();
  });

  it('follows the scale of the groups above it and its own, not the stepped density', () => {
    const context = { measurer: {} as PackTextMeasurer, resolution: 2 / 3 };
    const plain = square(SEPARATOR);
    expect(rasterRect(plain, axisPixels(context, plain))).not.toBeNull();
    // In a group scaled by 1.5 at 720p a pixel of the pack is one device pixel.
    const grouped = { ...context, pixelsPerUnit: 1 };
    expect(axisPixels(grouped, plain)).toEqual({ x: 1, y: 1 });
    expect(rasterRect(plain, axisPixels(grouped, plain))).toBeNull();
    // Scaled by 1.5 itself, as well; a turned-over scale counts as its size.
    const own = square({ ...SEPARATOR, scaleX: -1.5, scaleY: 1.5 });
    expect(axisPixels(context, own).x).toBeCloseTo(1, 12);
    expect(rasterRect(own, axisPixels(context, own))).toBeNull();
    // Scaled by 1.05, whose density is the step above 1 (the same as at 1.1), the size is the
    // real one: 300 × 1.05 is whole, 301 × 1.05 is not.
    expect(rasterRect(square({ width: 300, height: 20 }), { x: 1.05, y: 1 })).toBeNull();
    expect(rasterRect(square({ width: 301, height: 20 }), { x: 1.05, y: 1 })).not.toBeNull();
    // Left out, `pixelsPerUnit` is the resolution.
    expect(axisPixels({ ...context, resolution: 2 }, square({ scaleY: 0.5 }))).toEqual({
      x: 2,
      y: 1,
    });
  });

  it('shows nothing, and so has no picture, when it has no size or nothing to draw', () => {
    expect(rasterRect(square({ width: 0, height: 400 }), at(2 / 3))).toBeNull();
    expect(rasterRect(square({ ...SEPARATOR, fill: null }), at(2 / 3))).toBeNull();
    expect(rasterRect(square({ ...SEPARATOR, fill: { ...RED, a: 0 } }), at(2 / 3))).toBeNull();
    // A node scaled to nothing has no pixels either.
    expect(rasterRect(square(SEPARATOR), at(0))).toBeNull();
  });

  it('is drawn smooth when the band of its stroke does not land on whole device pixels', () => {
    const line = (width: number, align?: 'inside' | 'center' | 'outside' | 'inward') => ({
      width,
      colour: RED,
      ...(align === undefined ? {} : { align }),
    });
    const whole = { width: 300, height: 30 };
    // A line of 3 at 2/3 is 2 device pixels; a line of 1 is a part of one.
    expect(rasterRect(square({ ...whole, stroke: line(3) }), at(2 / 3))).toBeNull();
    expect(rasterRect(square({ ...whole, stroke: line(1) }), at(2 / 3))).not.toBeNull();
    expect(rasterRect(square({ ...whole, stroke: line(1) }), at(1))).toBeNull();
    // On the edge, the line reaches half its width each way: 2 on the edge of a box at 1 is whole
    // that way, 1 is half a pixel each way.
    expect(rasterRect(square({ ...whole, stroke: line(2, 'center') }), at(1))).toBeNull();
    expect(rasterRect(square({ ...whole, stroke: line(1, 'center') }), at(1))).not.toBeNull();
    expect(rasterRect(square({ ...whole, stroke: line(1, 'outside') }), at(1))).toBeNull();
    expect(rasterRect(square({ ...whole, stroke: line(1.5, 'inward') }), at(1))).not.toBeNull();
    // An inside line wider than half the box is held to half the box (here 1.5 of a box of 3).
    expect(rasterRect(square({ width: 3, height: 30, stroke: line(4) }), at(1))).not.toBeNull();
    expect(rasterRect(square({ width: 4, height: 30, stroke: line(4) }), at(1))).toBeNull();
  });

  it('keeps one picture for every place: its key is the shape’s and the density’s alone', () => {
    const a = rasterRect(square(SEPARATOR), at(2 / 3))!;
    const b = rasterRect(square({ ...SEPARATOR, x: 333.37, y: 12.5 }), at(2 / 3))!;
    expect(planShape(a, densityOf(2 / 3)).key).toBe(planShape(b, densityOf(2 / 3)).key);
  });
});

describe('the nine-slice of a plain box with square corners', () => {
  const square = (change: Partial<BoxShape> = {}): BoxShape =>
    box({ radius: [0, 0, 0, 0], ...change });

  it('has borders of one texel, so that a bar whose width moves is one picture', () => {
    const plan = planSliced(square({ width: 300.5, height: 20.25 }), 1)!;
    expect(plan.slice).toEqual({ left: 2, right: 2, top: 2, bottom: 2 });
    const keys = new Set(
      [40.37, 120.5, 300.25, 899.9].map(
        (width) => planSliced(square({ width, height: 20.25 }), 1)!.key,
      ),
    );
    expect(keys.size).toBe(1);
    expect(slicedSize(plan, square({ width: 120.5, height: 20.25 })).width).toBe(122.5);
  });

  it('draws a line thinner than the smallest middle as it is along that axis', () => {
    const line = square({ width: 1, height: 400 });
    const plan = planSliced(line, 2 / 3)!;
    // Not cut across (two thirds of a texel), cut down its length.
    expect(plan.shape).toMatchObject({ width: 1 });
    expect(plan.slice!.left).toBe(plan.originX);
    expect(plan.slice!.right).toBe(plan.padRight);
    expect(plan.slice!.top).toBeGreaterThan(plan.originY);
    expect(plan.width).toBe(3);
    const size = slicedSize(plan, line);
    expect(size.width).toBe(plan.width);
    expect(size.height).toBeCloseTo(plan.originY + 400 * (2 / 3) + plan.padBottom, 9);
  });

  it('keeps a stroke in the borders', () => {
    const plan = planSliced(
      square({ width: 300, height: 30, stroke: { width: 3, colour: RED } }),
      1,
    )!;
    expect(plan.slice!.left).toBe(1 + 4);
    expect(plan.tint).toBeNull();
  });
});

describe('the border of a picture', () => {
  const at = (perUnit: number) => ({ x: perUnit, y: perUnit });
  const line = { width: 2, colour: RED } as const;

  it('is a box with no fill: the stroke of the node, its size and its corners', () => {
    expect(rasterBorder(line, 50, 40, [8, 8, 8, 8], ONE)).toEqual({
      kind: 'box',
      width: 50,
      height: 40,
      radius: [8, 8, 8, 8],
      fill: null,
      stroke: line,
      shadow: null,
    });
  });

  it('is drawn smooth when rounded or off whole device pixels, and stays a Graphics otherwise', () => {
    expect(rasterBorder(line, 50, 40, [0, 0, 0, 0], ONE)).toBeNull();
    expect(rasterBorder(line, 51, 40, [0, 0, 0, 0], at(2))).toBeNull();
    expect(rasterBorder(line, 50, 40, [0, 0, 0, 0], at(2 / 3))).not.toBeNull();
    expect(rasterBorder(line, 300, 300, [0, 0, 0, 0], at(1.5))).toBeNull();
    expect(rasterBorder(line, 50.5, 40, [0, 0, 0, 0], ONE)).not.toBeNull();
    expect(rasterBorder(line, 50, 40, [0, 2, 0, 0], ONE)).not.toBeNull();
  });

  it('is nothing without a stroke or a size', () => {
    expect(rasterBorder(null, 50, 40, [8, 8, 8, 8], ONE)).toBeNull();
    expect(rasterBorder(line, 0, 40, [8, 8, 8, 8], ONE)).toBeNull();
  });
});

describe('the density', () => {
  it('is the pixels per pixel of the pack, in 1/1024ths so that 1, 2 and 1/2 stay exact', () => {
    expect([densityOf(1), densityOf(2), densityOf(0.5)]).toEqual([1, 2, 0.5]);
    expect(densityOf(4 / 3)).toBeCloseTo(4 / 3, 3);
    expect(densityOf(0)).toBeGreaterThan(0);
  });
});

describe('the density of a shape that shrinks on a card’s way out', () => {
  const node = (scale: number) => ({ scaleX: scale, scaleY: scale });
  const context = { resolution: 2, pixelsPerUnit: 2 } as Parameters<typeof shapePerUnit>[0];
  const held = { ...context, holdsShrunk: true };

  it('is that of its full size down to half of it', () => {
    expect([0.9, 0.6, 0.5].map((scale) => shapePerUnit(held, node(scale)))).toEqual([2, 2, 2]);
    expect(shapePerUnit(context, node(0.6))).toBeLessThan(2);
  });

  it('follows the ladder below half, and above its full size', () => {
    for (const scale of [0.25, 1.2]) {
      expect(shapePerUnit(held, node(scale))).toBe(shapePerUnit(context, node(scale)));
    }
    expect(shapePerUnit(held, node(0.25))).toBe(0.5);
  });
});

describe('the density of a shape in a scaled group', () => {
  it('is the root density as it is when nothing is scaled', () => {
    for (const root of [1, 1.5, 0.37, 2.6666]) expect(steppedPerUnit(root, root)).toBe(root);
  });

  it('is a step of the ladder at or above what is needed, and exactly 2 and 1/2 where they fall', () => {
    expect(steppedPerUnit(2, 1)).toBe(2);
    expect(steppedPerUnit(0.5, 1)).toBe(0.5);
    for (const ratio of [0.1, 0.3, 0.86, 1.01, 1.2, 1.5, 3.3, 7]) {
      const stepped = steppedPerUnit(ratio * 1.5, 1.5) / 1.5;
      expect(stepped).toBeGreaterThanOrEqual(ratio - 1e-9);
      // No more than a step (2^(1/4)) above what is needed.
      expect(stepped).toBeLessThan(ratio * 2 ** 0.25 + 1e-9);
    }
  });

  it('is a handful of densities over a pop from 0.86 through 1.2 and back', () => {
    const seen = new Set<number>();
    const at = (scale: number): void => void seen.add(steppedPerUnit(scale * 2, 2));
    for (let frame = 0; frame <= 60; frame++) at(0.86 + (1.2 - 0.86) * (frame / 60));
    for (let frame = 0; frame <= 60; frame++) at(1.2 - 0.2 * (frame / 60));
    expect(seen.size).toBeLessThanOrEqual(3);
  });

  it('stays finite for a scale that is nothing or not a number', () => {
    expect(steppedPerUnit(0, 2)).toBe(2);
    expect(steppedPerUnit(Number.NaN, 2)).toBe(2);
    expect(steppedPerUnit(1e-9, 2)).toBeGreaterThan(0);
  });
});

describe('the picture of a shape at its own size', () => {
  it('is the box and one texel round it, with the shape a whole texel in', () => {
    const plan = planShape(box(), 1);
    expect([plan.width, plan.height]).toEqual([42, 32]);
    expect([plan.originX, plan.originY, plan.padRight, plan.padBottom]).toEqual([1, 1, 1, 1]);
    expect(plan.slice).toBeNull();
  });

  it('has one texel to a pixel of the output: twice the texels at twice the density', () => {
    const plan = planShape(box(), 2);
    expect([plan.width, plan.height, plan.originX, plan.density]).toEqual([82, 62, 1, 2]);
  });

  it('holds the stroke and the shadow that leave the box, by the stroke’s side', () => {
    const outside = (align: 'inside' | 'center' | 'outside' | 'inward') =>
      planShape(box({ stroke: { width: 4, colour: BLUE, align } }), 1);
    expect(outside('inside').originX).toBe(1);
    expect(outside('inward').width).toBe(42);
    expect(outside('center').originX).toBe(3);
    expect(outside('center').width).toBe(46);
    expect(outside('outside').originX).toBe(5);
    expect(outside('outside').width).toBe(50);
    // A shadow 4 down, blurred by 8: its layers grow 4 past the outline, so it leaves by 4 on the
    // left and right, and by 4 + 4 below, but none above.
    const shadowed = planShape(box({ shadow: { x: 0, y: 4, blur: 8, colour: BLUE } }), 1);
    expect([shadowed.originX, shadowed.originY]).toEqual([5, 1]);
    expect([shadowed.width, shadowed.height]).toEqual([50, 40]);
  });

  it('holds the whole of a polygon’s points and of its sharp corners', () => {
    const plain = planShape(rasterPolygon(polygon())!, 1);
    expect([plain.width, plain.height]).toEqual([52, 52]);
    // A line 10 wide: half of it on each side; the mitre of a sharp corner reaches farther.
    const stroked = rasterPolygon(
      polygon({ closed: false, fill: null, stroke: { width: 10, colour: RED } }),
    )!;
    const line = planShape(stroked, 1);
    expect(line.originX).toBeGreaterThanOrEqual(1 + 5);
    const sharp = planShape(
      rasterPolygon(
        polygon({
          points: [0, 0, 40, 8, 0, 16],
          closed: false,
          fill: null,
          stroke: { width: 6, colour: RED },
        }),
      )!,
      1,
    );
    expect(sharp.width).toBeGreaterThan(40 + 2 + 3 + 3);
  });

  it('is as large as a polygon’s own points, wherever its node’s box lies', () => {
    // A chart line far from its node's corner: no picture for the empty space between.
    const far = planShape(
      rasterPolygon(polygon({ points: [500, 300, 600, 300, 600, 340], width: 700, height: 400 }))!,
      1,
    );
    expect([far.width, far.height]).toEqual([102, 42]);
    // The shape's own corner is left and above the picture: a negative place in it.
    expect([far.originX, far.originY]).toEqual([-499, -299]);
    // With a line: the half width of the stroke is added round the points, and nothing else.
    const stroked = planShape(
      rasterPolygon(
        polygon({
          points: [500, 300, 600, 300, 600, 340],
          closed: false,
          fill: null,
          stroke: { width: 4, colour: RED },
        }),
      )!,
      1,
    );
    expect(stroked.width).toBeLessThan(110);
    expect(stroked.height).toBeLessThan(50);
    // A polygon with a line of its own: the points of its fill take no stroke room.
    const own = planShape(
      rasterPolygon(
        polygon({
          points: [10, 10, 60, 10, 60, 40],
          linePoints: [10, 10, 60, 10],
          stroke: { width: 4, colour: RED },
        }),
      )!,
      1,
    );
    expect(own.height).toBe(30 + 2 + 2);
  });

  it('is drawn at a lower density when it would not fit in a texture', () => {
    const wide = planShape(box({ width: 9000 }), 1);
    expect(wide.width).toBeLessThanOrEqual(MAX_TEXTURE_SIDE);
    expect(wide.density).toBeLessThan(1);
    const tall = planShape(box({ height: 20_000 }), 2);
    expect(tall.height).toBeLessThanOrEqual(MAX_TEXTURE_SIDE);
  });

  it('is named by every property that changes a pixel, and by the density', () => {
    const keys = new Set<string>();
    const shapes: RasterShape[] = [
      box(),
      box({ width: 41 }),
      box({ radius: [6, 6, 6, 5] }),
      box({ fill: BLUE, stroke: { width: 2, colour: RED } }),
      box({ stroke: { width: 2, colour: RED } }),
      box({ stroke: { width: 2, colour: BLUE } }),
      box({ stroke: { width: 2, colour: RED, align: 'outside' } }),
      box({ shadow: { x: 0, y: 2, blur: 4, colour: BLUE } }),
      rasterPolygon(polygon())!,
      rasterPolygon(polygon({ points: [0, 50, 50, 0, 50, 49] }))!,
      rasterPolygon(polygon({ closed: false, fill: null, stroke: { width: 2, colour: RED } }))!,
      rasterPolygon(polygon({ stroke: { width: 2, colour: RED, cap: 'round' } }))!,
      rasterPolygon(polygon({ stroke: { width: 2, colour: RED, join: 'bevel' } }))!,
    ];
    for (const shape of shapes) keys.add(planShape(shape, 1).key);
    keys.add(planShape(box(), 2).key);
    expect(keys.size).toBe(shapes.length + 1);
  });
});

describe('the key of a polygon', () => {
  const shape = (points: number[]): RasterShape => rasterPolygon(polygon({ points }))!;
  const zigzag = (sign: number) =>
    Array.from({ length: 200 }, (_, i) => (i % 2 === 0 ? i : sign * ((i * 7) % 13)));

  it.each([
    ['an arrow up and an arrow down', [0, 0, -4, 8, 4, 8], [0, 0, -4, -8, 4, -8]],
    ['an arrow left and an arrow right', [0, 0, 8, -4, 8, 4], [0, 0, -8, -4, -8, 4]],
    ['bars that lean either way', [-3, 0, 5, 0, 3, 20, -5, 20], [3, 0, 5, 0, -3, 20, -5, 20]],
    [
      'arrows of fractional sizes',
      [0, 0, -12.5, 8.25, 12.5, 8.25],
      [0, 0, -12.5, -8.25, 12.5, -8.25],
    ],
    ['small whole points in another order', [3, 4, 6, 0, 2, 0], [3, 4, 6, 2, 0, 0]],
    ['a long zigzag and its mirror', zigzag(1), zigzag(-1)],
  ])('tells apart %s', (_name, a, b) => {
    expect(planShape(shape(a), 1).key).not.toBe(planShape(shape(b), 1).key);
  });

  it('is the same for the same points, short or long', () => {
    expect(planShape(shape([0, 0, 4, 8, -4, 8]), 1).key).toBe(
      planShape(shape([0, 0, 4, 8, -4, 8]), 1).key,
    );
    expect(planShape(shape(zigzag(1)), 1).key).toBe(planShape(shape(zigzag(1)), 1).key);
  });
});

describe('the corner radii a box draws', () => {
  it('are scaled down together when two on a side do not fit, as in CSS', () => {
    expect(fittedRadii([6, 6, 6, 6], 40, 30)).toEqual([6, 6, 6, 6]);
    expect(fittedRadii([20, 20, 20, 20], 40, 20)).toEqual([10, 10, 10, 10]);
    expect(fittedRadii([30, 10, 10, 10], 40, 100)).toEqual([30, 10, 10, 10]);
    expect(fittedRadii([30, 30, 0, 0], 40, 100)).toEqual([20, 20, 0, 0]);
  });
});

describe('the nine-slice of a plain rounded box', () => {
  const bar = (change: Partial<BoxShape> = {}): BoxShape =>
    box({ width: 300, height: 20, radius: [10, 10, 10, 10], ...change });

  it('is the box at the smallest size at which its middle is the same, cut where the corners end', () => {
    const plan = planSliced(bar(), 1)!;
    // The corners end 10 in, plus a texel for the edge of the curve; the middle is 2 texels wide.
    expect(plan.shape).toMatchObject({ width: 24 });
    expect(plan.width).toBe(26);
    expect(plan.slice).toEqual({ left: 12, right: 12, top: 1, bottom: 1 });
    expect(plan.key).toContain('"n":true');
  });

  it('stretches along the axis that is longer, and keeps the size of the one that is not', () => {
    // Twenty high cannot hold two radii of 10 and a middle: it is drawn as it is, 20 high.
    const plan = planSliced(bar(), 1)!;
    expect(plan.height).toBe(22);
    expect(slicedSize(plan, bar())).toEqual({ width: 302, height: 22 });
    expect(slicedSize(plan, bar({ width: 80 }))).toEqual({ width: 82, height: 22 });
    // Both axes long: both are cut.
    const panel = planSliced(box({ width: 200, height: 120 }), 1)!;
    expect(panel.slice).toEqual({ left: 8, right: 8, top: 8, bottom: 8 });
    expect(slicedSize(panel, box({ width: 200, height: 120 }))).toEqual({
      width: 202,
      height: 122,
    });
  });

  it('is one picture for every size it stretches to', () => {
    const keys = new Set([40, 100, 300, 1900].map((width) => planSliced(bar({ width }), 1)!.key));
    expect(keys.size).toBe(1);
    // Not for another density or look.
    expect(planSliced(bar(), 2)!.key).not.toBe(planSliced(bar(), 1)!.key);
    // A plain fill is white in the picture: every colour is the one picture, tinted.
    expect(planSliced(bar({ fill: BLUE }), 1)!.key).toBe(planSliced(bar(), 1)!.key);
    expect(planSliced(bar({ fill: BLUE }), 1)!.tint).toEqual(BLUE);
    expect(planSliced(bar({ stroke: { width: 2, colour: RED } }), 1)!.tint).toBeNull();
    expect(planSliced(bar({ shadow: { x: 0, y: 2, blur: 4, colour: BLUE } }), 1)!.key).not.toBe(
      planSliced(bar(), 1)!.key,
    );
    // An axis that is not cut keeps its size in the key.
    expect(planSliced(bar({ height: 20 }), 1)!.key).not.toBe(
      planSliced(bar({ height: 21 }), 1)!.key,
    );
  });

  it('is not cut for a box smaller than the picture, nor one that changes with its size', () => {
    expect(planSliced(box({ width: 20, height: 20, radius: [10, 10, 10, 10] }), 1)).toBeNull();
    const gradient = {
      kind: 'gradient',
      angle: 90,
      stops: [
        { colour: RED, at: null },
        { colour: BLUE, at: null },
      ],
    } as const;
    expect(planSliced(bar({ fill: gradient }), 1)).toBeNull();
    expect(planSliced(rasterPolygon(polygon())!, 1)).toBeNull();
  });

  it('keeps the stroke and the shadow in the borders', () => {
    const stroked = planSliced(
      bar({ radius: [4, 4, 4, 4], stroke: { width: 8, colour: BLUE } }),
      1,
    )!;
    // The line is wider than the corner: it decides how far the border goes.
    expect(stroked.slice!.left).toBe(1 + 9);
    // A shadow 12 to the right and blurred by 8 reaches 12 + 4 + ... past the left corner.
    const shadowed = planSliced(
      bar({ radius: [4, 4, 4, 4], shadow: { x: 12, y: 0, blur: 8, colour: BLUE } }),
      1,
    )!;
    const { slice } = shadowed;
    expect(slice!.left - shadowed.originX).toBeGreaterThan(12);
    // On the right the shadow is farther out but its curve ends close to the edge.
    expect(slice!.right - shadowed.padRight).toBeLessThan(slice!.left - shadowed.originX);
    // The middle holds the blur, so that no layer of the shadow is left out of the small box.
    const middle = shadowed.width - slice!.left - slice!.right;
    expect(middle).toBeGreaterThanOrEqual(8 + 2);
  });

  it('is not cut vertically for a pill, whose corners follow its height', () => {
    const pill = box({ width: 300, height: 20, radius: [999, 999, 999, 999] });
    const plan = planSliced(pill, 1)!;
    expect(plan.height).toBe(22);
    expect(plan.slice!.left).toBe(12);
    expect(slicedSize(plan, pill).height).toBe(22);
  });
});
