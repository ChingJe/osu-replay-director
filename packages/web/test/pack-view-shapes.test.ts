/**
 * How a style pack's shapes are put on the screen: which nodes are a smooth picture and which a
 * Graphics, that a picture is made once for a look and not again when its shape moves, fades or
 * (for a plain rounded box) changes size, how the density of the pixels sets its texels, and that
 * what a view held is let go of when it goes. What the pixels are is the end-to-end test's
 * (`shape-edges.e2e.ts`); the canvases here only write down what they were asked to draw.
 */
import { Container, NineSliceSprite, Point, Sprite } from 'pixi.js';
import type { Graphics } from 'pixi.js';
import { afterEach, describe, expect, it } from 'vitest';
import type { EllipseFrame, FrameNode, PolygonFrame, RectFrame } from '@ord/core';
import { PackView } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';
import { ShapeLayer } from '../src/render/pack/shape-layer.ts';
import { ShapeTextures, shapeTextures } from '../src/render/pack/shape-textures.ts';
import { canvasOf, useRecordingCanvases } from './recording-canvas.ts';

const recording = useRecordingCanvases();

const CONTEXT = { measurer: {} as PackTextMeasurer, resolution: 1, picture: () => null };
type GroupFrame = Extract<FrameNode, { type: 'group' }>;

const RED = { kind: 'colour', r: 255, g: 0, b: 0, a: 1 } as const;

function base() {
  return {
    id: null,
    x: 10,
    y: 20,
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
    width: 200,
    height: 40,
    radius: [8, 8, 8, 8],
    fill: RED,
    stroke: null,
    shadow: null,
    ...change,
  };
}

const views: PackView[] = [];
function view(): PackView {
  const made = new PackView();
  views.push(made);
  return made;
}
afterEach(() => {
  for (const made of views.splice(0)) made.destroy();
});

/** The Graphics and the picture of the first shape of a view. */
function parts(of: PackView) {
  const shape = of.display.children[0]!;
  return { shape, graphics: shape.children[0] as Graphics, picture: shape.children[1] };
}

describe('which shapes become pictures', () => {
  it('draws a rectangle with square corners as a Graphics, with no canvas', () => {
    const shown = view();
    shown.update([rect({ radius: [0, 0, 0, 0] })], CONTEXT);
    const { graphics, picture } = parts(shown);
    expect(graphics.context.instructions.length).toBeGreaterThan(0);
    expect(picture).toBeUndefined();
    expect(recording.made).toHaveLength(0);
  });

  it('draws rounded rectangles, ellipses and polygons as pictures, the Graphics left empty', () => {
    const ellipse: EllipseFrame = {
      ...base(),
      type: 'ellipse',
      width: 30,
      height: 30,
      fill: RED,
      stroke: null,
    };
    const triangle: PolygonFrame = {
      ...base(),
      type: 'polygon',
      width: 30,
      height: 30,
      points: [0, 30, 15, 0, 30, 30],
      closed: true,
      fill: RED,
      stroke: null,
    };
    for (const node of [rect(), ellipse, triangle]) {
      const shown = view();
      shown.update([node], CONTEXT);
      const { graphics, picture } = parts(shown);
      expect(picture).toHaveProperty('texture');
      expect(graphics.context.instructions).toHaveLength(0);
    }
    expect(recording.made).toHaveLength(3);
  });

  it('shows a rectangle that gains and loses its corners by whichever draws it', () => {
    const shown = view();
    shown.update([rect({ radius: [0, 0, 0, 0] })], CONTEXT);
    shown.update([rect({ radius: [4, 4, 4, 4] })], CONTEXT);
    let { graphics, picture } = parts(shown);
    expect(picture!.visible).toBe(true);
    expect(graphics.context.instructions).toHaveLength(0);
    shown.update([rect({ radius: [0, 0, 0, 0] })], CONTEXT);
    ({ graphics, picture } = parts(shown));
    expect(picture!.visible).toBe(false);
    expect(graphics.context.instructions.length).toBeGreaterThan(0);
  });

  it('shows a polygon whose box has no size (a pack gives its points alone)', () => {
    const shown = view();
    shown.update(
      [
        {
          ...base(),
          type: 'polygon',
          width: 0,
          height: 0,
          points: [10, 10, 50, 10, 50, 40],
          closed: true,
          fill: RED,
          stroke: null,
        } as PolygonFrame,
      ],
      CONTEXT,
    );
    expect(parts(shown).picture!.visible).toBe(true);
    expect(recording.made).toHaveLength(1);
  });

  it('puts the picture of a polygon where its points are, not at the corner of its box', () => {
    const shown = view();
    shown.update(
      [
        {
          ...base(),
          type: 'polygon',
          width: 700,
          height: 400,
          points: [500, 300, 600, 300, 600, 340],
          closed: true,
          fill: RED,
          stroke: null,
        } as PolygonFrame,
      ],
      CONTEXT,
    );
    const picture = parts(shown).picture as Sprite;
    expect([picture.x, picture.y]).toEqual([499, 299]);
    expect(shapeTextures.bytes).toBe(102 * 42 * 8);
  });

  it('shows nothing for a shape that has no size', () => {
    const shown = view();
    shown.update([rect({ width: 0 })], CONTEXT);
    expect(recording.made).toHaveLength(0);
  });
});

describe('a polygon whose points are left of or above its place', () => {
  // A corner bracket drawn from the bottom right corner of a box, leftwards and upwards.
  const bracket = (points: number[]): PolygonFrame => ({
    ...base(),
    type: 'polygon',
    width: 0,
    height: 0,
    points,
    closed: false,
    fill: null,
    stroke: { width: 2, colour: RED },
  });

  /** Where the points of the stroke land in the view, in the pixels of the pack. */
  function landed(node: PolygonFrame, resolution: number): number[] {
    const shown = view();
    shown.update([node], { ...CONTEXT, resolution });
    const picture = parts(shown).picture as Sprite;
    const canvas = canvasOf(parts(shown).shape);
    const { painted } = canvas;
    expect(painted.map((paint) => paint.action)).toEqual(['stroke']);
    const [a, , , d, e, f] = painted[0]!.transform;
    return painted[0]!.path.flatMap(({ args }) => {
      const texel = new Point(a! * args[0]! + e!, d! * args[1]! + f!);
      // Inside the picture, with room for the stroke: nothing of the line is cut off.
      expect(texel.x).toBeGreaterThanOrEqual(1);
      expect(texel.y).toBeGreaterThanOrEqual(1);
      expect(texel.x).toBeLessThanOrEqual(canvas.width - 1);
      expect(texel.y).toBeLessThanOrEqual(canvas.height - 1);
      const at = picture.toGlobal(texel);
      return [at.x, at.y];
    });
  }

  it('is drawn where its points are, at any density, not mirrored or moved to its top left', () => {
    const points = [-6, 0, 0, 0, 0, -6];
    for (const resolution of [1, 2, 0.5]) {
      const got = landed(bracket(points), resolution);
      const wanted = [10 - 6, 20, 10, 20, 10, 20 - 6];
      for (const [at, value] of got.entries()) expect(value).toBeCloseTo(wanted[at]!, 9);
    }
  });
});

describe('a rectangle with square corners that does not land on whole device pixels', () => {
  const square = (change: Partial<RectFrame> = {}): RectFrame =>
    rect({ radius: [0, 0, 0, 0], ...change });
  const HD_PIXELS = { ...CONTEXT, resolution: 2 / 3 };

  it('stays a Graphics, with no canvas, when its size is whole device pixels', () => {
    for (const [width, height, resolution] of [
      [300, 30, 1],
      [300, 30, 2 / 3],
      [300, 30, 4 / 3],
      [1, 400, 2],
    ] as const) {
      const shown = view();
      shown.update([square({ width, height, x: 10.37 })], { ...CONTEXT, resolution });
      const { graphics, picture } = parts(shown);
      expect(graphics.context.instructions.length).toBeGreaterThan(0);
      expect(picture).toBeUndefined();
    }
    expect(recording.made).toHaveLength(0);
  });

  it('is a smooth picture when it is a part of a device pixel off (a 1 px line at 720p)', () => {
    const shown = view();
    shown.update([square({ width: 1, height: 400 })], HD_PIXELS);
    const { graphics, picture } = parts(shown);
    expect(graphics.context.instructions).toHaveLength(0);
    expect(picture!.visible).toBe(true);
    expect(picture!.label).toBe('shape');
    // Cut into three down its length, drawn as it is across.
    expect(picture).toBeInstanceOf(NineSliceSprite);
    expect(recording.made).toHaveLength(1);
    expect(recording.made[0]!.width).toBe(3);
  });

  it('switches both ways as its size changes, and lets go of the picture', () => {
    const start = shapeTextures.count;
    const shown = view();
    shown.update([square({ width: 300 })], CONTEXT);
    shown.update([square({ width: 300.5 })], CONTEXT);
    let { graphics, picture } = parts(shown);
    expect(picture!.visible).toBe(true);
    expect(graphics.context.instructions).toHaveLength(0);
    shown.update([square({ width: 300 })], CONTEXT);
    ({ graphics, picture } = parts(shown));
    expect(picture!.visible).toBe(false);
    expect(graphics.context.instructions.length).toBeGreaterThan(0);
    shapeTextures.clear();
    expect(shapeTextures.count).toBe(start);
    shown.update([square({ width: 300.5 })], CONTEXT);
    expect(parts(shown).picture!.visible).toBe(true);
    for (const made of views.splice(0)) made.destroy();
    shapeTextures.clear();
    expect(shapeTextures.count).toBe(start);
  });

  it('draws again when only the resolution changes whether it is whole, at the same density', () => {
    // 3 × 2/3 is 2 device pixels; 3 × 0.6667 is not whole, and both are drawn at 683/1024.
    const shown = view();
    shown.update([square({ width: 3, height: 30 })], HD_PIXELS);
    expect(parts(shown).picture).toBeUndefined();
    shown.update([square({ width: 3, height: 30 })], { ...CONTEXT, resolution: 0.6667 });
    expect(parts(shown).picture!.visible).toBe(true);
    expect(parts(shown).graphics.context.instructions).toHaveLength(0);
    shown.update([square({ width: 3, height: 30 })], HD_PIXELS);
    expect(parts(shown).picture!.visible).toBe(false);
    expect(parts(shown).graphics.context.instructions.length).toBeGreaterThan(0);
  });

  it('draws again when its own scale changes whether it is whole, within one step of density', () => {
    // 10 × 1.1 is 11 and 10 × 1.05 is 10.5; both scales are drawn at the step above 1.
    const shown = view();
    shown.update([square({ width: 10, height: 20, scaleX: 1.1, scaleY: 1.1 })], CONTEXT);
    expect(parts(shown).picture).toBeUndefined();
    shown.update([square({ width: 10, height: 20, scaleX: 1.05, scaleY: 1.05 })], CONTEXT);
    expect(parts(shown).picture!.visible).toBe(true);
    shown.update([square({ width: 10, height: 20, scaleX: 1.1, scaleY: 1.1 })], CONTEXT);
    expect(parts(shown).picture!.visible).toBe(false);
    expect(parts(shown).graphics.context.instructions.length).toBeGreaterThan(0);
  });

  it('is one nine-slice picture for a plain bar whose width changes every frame', () => {
    const shown = view();
    for (let frame = 0; frame < 60; frame++) {
      shown.update([square({ width: 40.37 + frame * 7.3, height: 12 })], HD_PIXELS);
    }
    expect(parts(shown).picture).toBeInstanceOf(NineSliceSprite);
    expect(recording.made).toHaveLength(1);
  });

  it('takes each axis of a group scaled unevenly apart, not their mean', () => {
    // Under a group scaled 2 across and 0.5 down, a 2×1 box is 4×0.5 device pixels: the mean of
    // the two scales (1) would call it whole.
    const inGroup = (child: RectFrame, scaleX: number, scaleY: number): GroupFrame => ({
      ...base(),
      type: 'group',
      width: 100,
      height: 100,
      clip: false,
      radius: [0, 0, 0, 0],
      scaleX,
      scaleY,
      children: [child],
    });
    const box = square({ width: 2, height: 1 });
    const uneven = view();
    uneven.update([inGroup(box, 2, 0.5)], CONTEXT);
    const unevenShape = parts(uneven).shape.children[0]!.children[0]!;
    expect(unevenShape.children[1]!.visible).toBe(true);
    expect((unevenShape.children[0] as Graphics).context.instructions).toHaveLength(0);
    // Two nested groups that undo each other along each axis leave it whole again.
    const undone = view();
    undone.update([inGroup({ ...inGroup(box, 0.5, 2), x: 0, y: 0 } as never, 2, 0.5)], CONTEXT);
    const inner = parts(undone).shape.children[0]!.children[0]!.children[0]!.children[0]!;
    expect(inner.children[1]).toBeUndefined();
    expect((inner.children[0] as Graphics).context.instructions.length).toBeGreaterThan(0);
  });

  it('shares one picture between the rules of a board, wherever each one is', () => {
    const shown = view();
    shown.update(
      Array.from({ length: 50 }, (_, row) =>
        square({ y: 30.5 + row * 21.6, width: 600, height: 1 }),
      ),
      HD_PIXELS,
    );
    expect(recording.made).toHaveLength(1);
    expect(shapeTextures.count).toBe(1);
  });
});

describe('a picture that is made once', () => {
  it('is not drawn again when its shape moves, turns or fades', () => {
    const shown = view();
    shown.update([rect()], CONTEXT);
    const drawn = recording.made.length;
    const texture = (parts(shown).picture as NineSliceSprite).texture;
    for (const change of [
      { x: 500, y: 300 },
      { rotation: 45 },
      { opacity: 0.2 },
      { translate: [5, 5] as const },
    ]) {
      shown.update([rect(change)], CONTEXT);
    }
    expect(recording.made).toHaveLength(drawn);
    expect((parts(shown).picture as NineSliceSprite).texture).toBe(texture);
  });

  it('is shared by two shapes that look the same', () => {
    const shown = view();
    shown.update([rect(), rect({ x: 400 })], CONTEXT);
    expect(recording.made).toHaveLength(1);
    expect(shapeTextures.count).toBe(1);
  });

  it('is drawn again when what it shows changes', () => {
    const shown = view();
    shown.update([rect()], CONTEXT);
    shown.update([rect({ stroke: { width: 2, colour: RED } })], CONTEXT);
    shown.update([rect({ radius: [8, 8, 8, 9] })], CONTEXT);
    expect(recording.made).toHaveLength(3);
  });

  it('is one picture for every colour of a plain fill, shown in its colour by the sprite', () => {
    const shown = view();
    const green = { kind: 'colour', r: 0, g: 255, b: 0, a: 0.5 } as const;
    shown.update([rect(), rect({ fill: green, x: 300 })], CONTEXT);
    expect(recording.made).toHaveLength(1);
    const [red, other] = shown.display.children.map(
      (child) => child.children[1] as NineSliceSprite,
    );
    expect([red!.tint, red!.alpha]).toEqual([0xff0000, 1]);
    expect([other!.tint, other!.alpha]).toEqual([0x00ff00, 0.5]);
    expect(red!.texture).toBe(other!.texture);
    // The picture is drawn white; a stroke has colours of its own and is drawn in them.
    expect(recording.made[0]!.painted[0]!.style).toBe('rgba(255, 255, 255, 1)');
    shown.update([rect({ stroke: { width: 2, colour: RED } })], CONTEXT);
    expect(red!.tint).toBe(0xffffff);
  });

  it('is the same again when the look comes back, and for a view made later (a seek)', () => {
    const shown = view();
    shown.update([rect({ radius: [5, 5, 5, 5] })], CONTEXT);
    const first = (parts(shown).picture as NineSliceSprite).texture;
    shown.update([rect({ radius: [6, 6, 6, 6] })], CONTEXT);
    shown.update([rect({ radius: [5, 5, 5, 5] })], CONTEXT);
    expect((parts(shown).picture as NineSliceSprite).texture).toBe(first);
    const later = view();
    later.update([rect({ radius: [5, 5, 5, 5] })], CONTEXT);
    expect((parts(later).picture as NineSliceSprite).texture).toBe(first);
    expect(recording.made).toHaveLength(2);
  });
});

describe('a plain rounded box that changes size', () => {
  it('is one nine-slice picture at every size it is larger than', () => {
    const shown = view();
    shown.update([rect({ width: 200 })], CONTEXT);
    const picture = parts(shown).picture as NineSliceSprite;
    expect(picture).toBeInstanceOf(NineSliceSprite);
    const drawn = recording.made.length;
    const sizes: number[] = [];
    for (const width of [180, 120, 400, 61.5, 1900]) {
      shown.update([rect({ width })], CONTEXT);
      sizes.push(picture.width);
    }
    expect(recording.made).toHaveLength(drawn);
    // The picture is the box with a texel round it, stretched along the box.
    expect(sizes).toEqual([182, 122, 402, 63.5, 1902]);
    expect(picture.height).toBe(42);
    expect(picture.scale.x).toBe(1);
    expect([picture.x, picture.y]).toEqual([-1, -1]);
  });

  it('is drawn as it is when it is smaller than the picture', () => {
    const shown = view();
    shown.update([rect({ width: 200 })], CONTEXT);
    shown.update([rect({ width: 10 })], CONTEXT);
    expect(recording.made).toHaveLength(2);
    expect(canvasOf(parts(shown).shape).width).toBe(12);
    // A box that grows past the size where the picture can be cut takes the cut picture again.
    shown.update([rect({ width: 200 })], CONTEXT);
    expect(recording.made).toHaveLength(2);
  });

  it('is drawn again at each size when it has a gradient fill', () => {
    const gradient = {
      kind: 'gradient',
      angle: 90,
      stops: [
        { colour: RED, at: null },
        { colour: { ...RED, r: 0 }, at: null },
      ],
    } as const;
    const shown = view();
    shown.update([rect({ fill: gradient, width: 200 })], CONTEXT);
    shown.update([rect({ fill: gradient, width: 220 })], CONTEXT);
    expect(recording.made).toHaveLength(2);
    expect(parts(shown).picture).toBeInstanceOf(Sprite);
    expect(parts(shown).picture).not.toBeInstanceOf(NineSliceSprite);
  });
});

describe('the gradient of a polygon', () => {
  const gradient = (angle: number) =>
    ({
      kind: 'gradient',
      angle,
      stops: [
        { colour: RED, at: null },
        { colour: { ...RED, r: 0 }, at: null },
      ],
    }) as const;
  const shown = (angle: number): [number, number, number, number] => {
    const shownView = view();
    // The points lie in the middle of a larger box: they do not fill it.
    shownView.update(
      [
        {
          ...base(),
          type: 'polygon',
          width: 100,
          height: 100,
          points: [20, 10, 60, 10, 60, 50],
          closed: true,
          fill: gradient(angle),
          stroke: null,
        } as PolygonFrame,
      ],
      CONTEXT,
    );
    const painted = canvasOf(parts(shownView).shape).painted[0]!;
    return (painted.style as unknown as { args: [number, number, number, number] }).args;
  };

  it('is laid over the box of the points, with the line of the node’s own box (as Pixi’s local fill did)', () => {
    // To the right: from the left to the right edge of the points, across their middle.
    // (The angle's direction is a sine and a cosine: the last digit is not exact.)
    const close = (got: number[], wanted: number[]): void => {
      for (const [at, value] of wanted.entries()) expect(got[at]).toBeCloseTo(value, 9);
    };
    close(shown(90), [20, 30, 60, 30]);
    // Downwards: from the top to the bottom edge of the points.
    close(shown(180), [40, 10, 40, 50]);
  });
});

describe('a gradient whose stops lie outside 0–100 %', () => {
  const colour = (r: number) => ({ ...RED, r });
  const outside = {
    kind: 'gradient',
    angle: 90,
    stops: [
      { colour: colour(0), at: -0.25 },
      { colour: colour(100), at: 0.5 },
      { colour: colour(200), at: 1.5 },
    ],
  } as const;

  it('is drawn with the stops held to the ends (a canvas refuses a stop beyond them)', () => {
    const shown = view();
    shown.update([rect({ fill: outside, width: 200, height: 40 })], CONTEXT);
    const painted = canvasOf(parts(shown).shape).painted;
    const stops = (painted[0]!.style as { stops: [number, string][] }).stops;
    expect(stops.map(([offset]) => offset)).toEqual([0, 0.5, 1]);
  });

  it('is so as a round gradient too', () => {
    const shown = view();
    shown.update([rect({ fill: { ...outside, radial: true }, width: 200, height: 40 })], CONTEXT);
    expect(recording.made).toHaveLength(1);
  });
});

describe('the density', () => {
  it('makes a texel of every pixel of the output: the pack’s pixels × the scale of the frame', () => {
    const at1 = view();
    at1.update([rect()], { ...CONTEXT, resolution: 1 });
    const at2 = view();
    at2.update([rect({ x: 3 })], { ...CONTEXT, resolution: 2 });
    const [one, two] = recording.made;
    expect([one!.width, one!.height]).toEqual([22, 22]);
    expect([two!.width, two!.height]).toEqual([38, 38]);
    const picture = parts(at2).picture as NineSliceSprite;
    expect(picture.scale.x).toBe(0.5);
    // The stretched size is in texels, as is the border it keeps.
    expect(picture.width).toBe(2 + 200 * 2);
    expect(picture.height).toBe(2 + 40 * 2);
    expect([picture.x, picture.y]).toEqual([-0.5, -0.5]);
  });

  it('follows the scale of the groups above a shape (pixelsPerUnit) before the resolution', () => {
    const shown = view();
    shown.update([rect()], { ...CONTEXT, resolution: 1, pixelsPerUnit: 1.5 });
    expect(parts(shown).picture!.scale.x).toBeCloseTo(1 / 1.5, 6);
  });

  it('draws a shape in a group that pops with a few pictures, not one per frame', () => {
    const shown = view();
    const group = (scale: number): GroupFrame => ({
      ...base(),
      type: 'group',
      width: 200,
      height: 40,
      scaleX: scale,
      scaleY: scale,
      clip: false,
      radius: [0, 0, 0, 0],
      children: [rect()],
    });
    // 0.86 up to 1.2 and back to 1 in 40 frames.
    for (let frame = 0; frame <= 40; frame++) {
      const scale = frame <= 20 ? 0.86 + (0.34 * frame) / 20 : 1.2 - (0.2 * (frame - 20)) / 20;
      shown.update([group(scale)], { ...CONTEXT, resolution: 1 });
    }
    expect(recording.made.length).toBeLessThanOrEqual(3);
  });

  it('is drawn finer for a shape that is scaled up itself, so that it stays sharp', () => {
    const shown = view();
    shown.update([rect({ scaleX: 2, scaleY: 2 })], { ...CONTEXT, resolution: 1.5 });
    expect(parts(shown).picture!.scale.x).toBeCloseTo(1 / 3, 6);
    // Scaled along one axis, it is as fine as the larger scale needs.
    const stretched = view();
    stretched.update([rect({ scaleX: 4, scaleY: 1 })], { ...CONTEXT, resolution: 1 });
    expect(parts(stretched).picture!.scale.x).toBeCloseTo(1 / 4, 6);
    // Scaled down, it is drawn coarser (a step at or above what its size needs).
    const small = view();
    small.update([rect({ scaleX: 0.5, scaleY: 0.5 })], { ...CONTEXT, resolution: 1 });
    expect(parts(small).picture!.scale.x).toBeCloseTo(2, 6);
  });

  it('is drawn again when its own scale passes to another step, not at each change of it', () => {
    const shown = view();
    shown.update([rect({ scaleX: 1.5, scaleY: 1.5 })], CONTEXT);
    shown.update([rect({ scaleX: 1.55, scaleY: 1.55 })], CONTEXT);
    expect(recording.made).toHaveLength(1);
    shown.update([rect({ scaleX: 2.5, scaleY: 2.5 })], CONTEXT);
    expect(recording.made).toHaveLength(2);
  });

  it('draws the shape again when only the density changes', () => {
    const shown = view();
    shown.update([rect()], { ...CONTEXT, resolution: 1 });
    shown.update([rect()], { ...CONTEXT, resolution: 2 });
    expect(recording.made).toHaveLength(2);
  });
});

describe('what a view holds', () => {
  it('is let go of when the view goes, and a picture nobody shows goes when the budget is out', () => {
    const shown = view();
    shown.update([rect()], CONTEXT);
    expect(shapeTextures.count).toBe(1);
    expect(shapeTextures.bytes).toBe(22 * 22 * 8);
    for (const made of views.splice(0)) made.destroy();
    // Kept, so that the next view with the shape takes it, until the budget or a clear says no.
    expect(shapeTextures.count).toBe(1);
    shapeTextures.clear();
    expect(shapeTextures.count).toBe(0);
    expect(shapeTextures.bytes).toBe(0);
  });

  it('has its sprite destroyed before the cache may destroy the picture it shows', () => {
    const parent = new Container();
    const layer = new ShapeLayer(parent, new ShapeTextures(() => 0));
    layer.useRaster(
      {
        kind: 'box',
        width: 20,
        height: 10,
        radius: [3, 3, 3, 3],
        fill: RED,
        stroke: null,
        shadow: null,
      },
      1,
    );
    const sprite = parent.children[1] as Sprite;
    const order: string[] = [];
    const destroySprite = sprite.destroy.bind(sprite);
    sprite.destroy = (...args) => {
      order.push('sprite');
      destroySprite(...args);
    };
    const texture = sprite.texture;
    const destroyTexture = texture.destroy.bind(texture);
    texture.destroy = (...args) => {
      order.push('texture');
      destroyTexture(...args);
    };
    layer.destroy();
    expect(order).toEqual(['sprite', 'texture']);
  });

  it('is let go of by the shapes in a group that goes', () => {
    const shown = view();
    const group = (): GroupFrame => ({
      ...base(),
      type: 'group',
      width: 200,
      height: 40,
      clip: false,
      radius: [0, 0, 0, 0],
      children: [rect(), rect({ radius: [4, 4, 4, 4] })],
    });
    shown.update([group()], CONTEXT);
    expect(shapeTextures.count).toBe(2);
    // Held by the view: not let go of by a clear while the group is there.
    shapeTextures.clear();
    expect(shapeTextures.count).toBe(2);
    // The group is replaced by a node of another kind: its views are destroyed.
    shown.update([rect({ radius: [0, 0, 0, 0] })], CONTEXT);
    shapeTextures.clear();
    expect(shapeTextures.count).toBe(0);
  });

  it('is let go of when the shape stops being a picture', () => {
    const shown = view();
    shown.update([rect()], CONTEXT);
    shown.update([rect({ radius: [0, 0, 0, 0] })], CONTEXT);
    shapeTextures.clear();
    expect(shapeTextures.count).toBe(0);
  });
});
