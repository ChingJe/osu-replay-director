/**
 * How a group's clip and a picture's cut are put on the screen: a box with a rounded corner cuts
 * with a sprite of a smooth white picture of the box (Pixi's alpha mask, which takes the coverage
 * of the picture's edge), held in the cache of the pictures of shapes and laid like a shape's
 * picture; a box with square corners cuts with a Graphics (the stencil, whose edges are on the
 * pixel grid), as before. What the pixels are is the end-to-end test's (`mask-edges.e2e.ts`).
 */
import { Container, Graphics, NineSliceSprite, Sprite, Texture } from 'pixi.js';
import { afterEach, describe, expect, it } from 'vitest';
import type { FrameNode, ImageFrame, Radii, RectFrame } from '@ord/core';
import { MaskLayer } from '../src/render/pack/mask-layer.ts';
import { SmoothCutEffect } from '../src/render/pack/smooth-cut.ts';
import { PackView } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';
import { densityOf, planShape, steppedPerUnit } from '../src/render/pack/shape-plan.ts';
import { ShapeTextures, shapeTextures } from '../src/render/pack/shape-textures.ts';
import { cutOf } from './cut-of.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

const recording = useRecordingCanvases();

type GroupFrame = Extract<FrameNode, { type: 'group' }>;

/** A picture of 100×100 without pixels behind it. */
const PICTURE = (() => {
  const made = new Texture();
  Object.defineProperty(made, 'width', { value: 100 });
  Object.defineProperty(made, 'height', { value: 100 });
  return { texture: made, slice: null };
})();

const CONTEXT = {
  measurer: {} as PackTextMeasurer,
  resolution: 1,
  picture: () => PICTURE,
};

const WHITE = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as const;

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

const square = (): RectFrame => ({
  ...base(),
  type: 'rect',
  width: 300,
  height: 200,
  radius: [0, 0, 0, 0],
  fill: { kind: 'colour', r: 0, g: 128, b: 255, a: 1 },
  stroke: null,
  shadow: null,
});

function group(change: Partial<GroupFrame> = {}): GroupFrame {
  return {
    ...base(),
    type: 'group',
    width: 120,
    height: 80,
    clip: true,
    radius: [16, 16, 16, 16],
    children: [square()],
    ...change,
  };
}

function image(change: Partial<ImageFrame> = {}): ImageFrame {
  return {
    ...base(),
    type: 'image',
    width: 50,
    height: 40,
    src: { kind: 'image', source: 'avatar', id: 'a' },
    fit: 'cover',
    tint: null,
    radius: [8, 8, 8, 8],
    stroke: null,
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

/** The node a view shows its first node with. */
const first = (shown: PackView): Container => shown.display.children[0] as Container;

/** What cuts a group: what its own display object is cut with. */
const groupMask = (shown: PackView): Container | null => cutOf(first(shown));

/** What cuts a picture: the mask of its sprite. */
function imageMask(shown: PackView): Container | null {
  const sprite = first(shown).children.find(
    (child) => child instanceof Sprite && child.label !== 'shape',
  ) as Sprite;
  return cutOf(sprite);
}

/** The plan of the white box a mask of `width`×`height` with `radius` is drawn as, at `density`. */
const planOf = (width: number, height: number, radius: Radii, density: number) =>
  planShape(
    { kind: 'box', width, height, radius, fill: WHITE, stroke: null, shadow: null },
    density,
  );

/** Expects `mask` to be a plain sprite of the cached picture of that box, laid as a shape's is. */
function expectSmooth(
  mask: Container | null,
  owner: Container,
  width: number,
  height: number,
  radius: Radii,
  density: number,
): void {
  // A plain Sprite, laid at its own size (a NineSliceSprite is stretched in nine parts).
  expect(mask).toBeInstanceOf(Sprite);
  expect(mask).not.toBeInstanceOf(NineSliceSprite);
  const sprite = mask as Sprite;
  const plan = planOf(width, height, radius, density);
  expect(plan.slice).toBeNull();
  expect(sprite.texture.label).toBe(plan.key);
  expect(sprite.texture.source.resource).toMatchObject({ width: plan.width, height: plan.height });
  expect(sprite.scale.x).toBeCloseTo(1 / plan.density, 9);
  expect(sprite.scale.y).toBeCloseTo(1 / plan.density, 9);
  expect(sprite.x).toBeCloseTo(-plan.originX / plan.density, 9);
  expect(sprite.y).toBeCloseTo(-plan.originY / plan.density, 9);
  // In the tree of the node it cuts, so that it moves, turns and scales with the node, and never
  // drawn itself nor counted in its bounds.
  expect(sprite.parent).toBe(owner);
  expect(sprite.renderable).toBe(false);
  expect(sprite.measurable).toBe(false);
}

describe('a rounded clip of a group', () => {
  it('cuts with a sprite of the cached white rounded box, laid as a shape’s picture', () => {
    const shown = view();
    shown.update([group()], CONTEXT);
    expectSmooth(groupMask(shown), first(shown), 120, 80, [16, 16, 16, 16], 1);
    expect(shapeTextures.count).toBe(1);
  });

  it('is drawn at the density of the group: its scale and the pixels above it', () => {
    const shown = view();
    shown.update([group({ scaleX: 1.5, scaleY: 1.5 })], { ...CONTEXT, resolution: 2 });
    // 2 × 1.5 = 3 device pixels to a pixel of the group (a step of the ladder from 2).
    const density = densityOf(steppedPerUnit(3, 2));
    expect(density).toBeGreaterThanOrEqual(3);
    expectSmooth(groupMask(shown), first(shown), 120, 80, [16, 16, 16, 16], density);
    const fractional = view();
    fractional.update([group({ x: 10.37 })], { ...CONTEXT, resolution: 1.5 });
    expectSmooth(groupMask(fractional), first(fractional), 120, 80, [16, 16, 16, 16], 1.5);
  });

  it('keeps per-corner radii', () => {
    const shown = view();
    shown.update([group({ radius: [0, 24, 6, 0] })], CONTEXT);
    expectSmooth(groupMask(shown), first(shown), 120, 80, [0, 24, 6, 0], 1);
  });

  it('stays a Graphics, with no picture, when its corners are square', () => {
    const shown = view();
    shown.update([group({ radius: [0, 0, 0, 0] })], CONTEXT);
    const mask = groupMask(shown);
    expect(mask).toBeInstanceOf(Graphics);
    expect((mask as Graphics).context.instructions.length).toBeGreaterThan(0);
    expect(recording.made).toHaveLength(0);
    expect(shapeTextures.count).toBe(0);
  });

  it('is not drawn again for the same frame, nor when the group moves or fades', () => {
    const shown = view();
    shown.update([group()], CONTEXT);
    const drawn = shapeTextures.drawn;
    const mask = groupMask(shown);
    shown.update([group()], CONTEXT);
    shown.update([group({ x: 40.5, y: 3, opacity: 0.4, rotation: 12 })], CONTEXT);
    expect(shapeTextures.drawn).toBe(drawn);
    expect(recording.made).toHaveLength(1);
    expect(groupMask(shown)).toBe(mask);
  });

  it('is drawn again when its size, radius or density changes, and lets go of the old picture', () => {
    const shown = view();
    shown.update([group()], CONTEXT);
    shown.update([group({ width: 140 })], CONTEXT);
    shown.update([group({ width: 140, radius: [10, 10, 10, 10] })], CONTEXT);
    shown.update([group({ width: 140, radius: [10, 10, 10, 10] })], { ...CONTEXT, resolution: 2 });
    expect(recording.made).toHaveLength(4);
    expectSmooth(groupMask(shown), first(shown), 140, 80, [10, 10, 10, 10], 2);
    // Only the last picture is held: a clear lets go of the three others.
    shapeTextures.clear();
    expect(shapeTextures.count).toBe(1);
  });

  it('goes with the clip, and its picture is let go of', () => {
    const shown = view();
    shown.update([group()], CONTEXT);
    shown.update([group({ clip: false })], CONTEXT);
    expect(groupMask(shown)).toBeNull();
    expect(first(shown).children.some((child) => child.label === 'shape')).toBe(false);
    shapeTextures.clear();
    expect(shapeTextures.count).toBe(0);
  });
});

describe('a rounded cut of a picture', () => {
  it('cuts with a sprite of the cached white rounded box, laid as a shape’s picture', () => {
    const shown = view();
    shown.update([image()], CONTEXT);
    expectSmooth(imageMask(shown), first(shown), 50, 40, [8, 8, 8, 8], 1);
  });

  it('is drawn at the density of the picture’s node', () => {
    const shown = view();
    shown.update([image({ scaleX: 2, scaleY: 2 })], { ...CONTEXT, resolution: 1.5 });
    expectSmooth(imageMask(shown), first(shown), 50, 40, [8, 8, 8, 8], 3);
  });

  it('shares one picture between the pictures of a board that are cut alike', () => {
    const shown = view();
    shown.update(
      Array.from({ length: 20 }, (_, row) => image({ y: row * 44 })),
      CONTEXT,
    );
    expect(recording.made).toHaveLength(1);
    expect(shapeTextures.count).toBe(1);
  });

  it('stays a Graphics, with no picture, when the picture only overflows its square box', () => {
    const shown = view();
    shown.update([image({ radius: [0, 0, 0, 0] })], CONTEXT);
    expect(imageMask(shown)).toBeInstanceOf(Graphics);
    expect(recording.made).toHaveLength(0);
  });
});

describe('a radius that animates from 0 and back', () => {
  for (const [name, node, mask] of [
    ['a group', (radius: number) => group({ radius: [radius, radius, radius, radius] }), groupMask],
    [
      'a picture',
      (radius: number) => image({ radius: [radius, radius, radius, radius] }),
      imageMask,
    ],
  ] as const) {
    it(`swaps the Graphics and the sprite of ${name} both ways, and lets go of every picture`, () => {
      const start = shapeTextures.count;
      const shown = view();
      shown.update([node(0)], CONTEXT);
      expect(mask(shown)).toBeInstanceOf(Graphics);
      shown.update([node(6)], CONTEXT);
      expect(mask(shown)).toBeInstanceOf(Sprite);
      // The Graphics that cut before is gone: no stale mask is left in the tree to be drawn.
      expect(
        first(shown).children.some((child) => child instanceof Graphics && child.label === 'mask'),
      ).toBe(false);
      shown.update([node(12)], CONTEXT);
      shown.update([node(0)], CONTEXT);
      const square = mask(shown);
      expect(square).toBeInstanceOf(Graphics);
      expect((square as Graphics).context.instructions.length).toBeGreaterThan(0);
      expect(first(shown).children.some((child) => child.label === 'shape')).toBe(false);
      shapeTextures.clear();
      expect(shapeTextures.count).toBe(start);
      shown.update([node(6)], CONTEXT);
      expect(mask(shown)).toBeInstanceOf(Sprite);
      for (const made of views.splice(0)) made.destroy();
      shapeTextures.clear();
      expect(shapeTextures.count).toBe(start);
    });
  }
});

describe('the effect a smooth cut draws with', () => {
  /** The smooth cuts on `target`, and the place of each among its effects. */
  const smoothCuts = (target: Container) =>
    (target.effects ?? []).filter((effect) => effect instanceof SmoothCutEffect);

  it('is one smooth cut with the sprite, for a group and for a picture, in place of a mask', () => {
    const shown = view();
    shown.update([group()], CONTEXT);
    const cuts = smoothCuts(first(shown));
    expect(cuts).toHaveLength(1);
    expect(cuts[0]!.filter.sprite).toBe(groupMask(shown));
    expect(first(shown).mask ?? null).toBeNull();
    const pictured = view();
    pictured.update([image()], CONTEXT);
    const sprite = imageMask(pictured)!;
    const masked = first(pictured).children.find((child) => cutOf(child) === sprite) as Container;
    expect(smoothCuts(masked).map((cut) => cut.filter.sprite)).toEqual([sprite]);
    expect(masked.mask ?? null).toBeNull();
  });

  it('cuts outside the filters of what it cuts: a blurred picture is blurred, then cut', () => {
    const pictured = view();
    pictured.update([image({ blur: 4 })], CONTEXT);
    const sprite = first(pictured).children.find(
      (child) => child instanceof Sprite && child.label !== 'shape',
    ) as Sprite;
    expect(sprite.filters).toHaveLength(1);
    const effects = sprite.effects ?? [];
    expect(effects).toHaveLength(2);
    // Pixi draws an object's effects the first outermost: the blur is drawn inside the cut.
    expect(effects[0]).toBeInstanceOf(SmoothCutEffect);
  });

  it('bounds what it cuts by its box, as a mask does: what overflows does not count', () => {
    const shown = view();
    const wide = { ...square(), x: -200, y: -100, width: 600, height: 400 } as RectFrame;
    shown.update([group({ children: [wide] })], CONTEXT);
    const local = first(shown).getLocalBounds();
    const global = first(shown).getBounds();
    // The box, 120×80 at (10, 20), and the clear texel around its picture.
    for (const [bounds, x, y] of [
      [local, 0, 0],
      [global, 10, 20],
    ] as const) {
      expect(bounds.minX).toBeGreaterThanOrEqual(x - 1);
      expect(bounds.minY).toBeGreaterThanOrEqual(y - 1);
      expect(bounds.maxX).toBeLessThanOrEqual(x + 121);
      expect(bounds.maxY).toBeLessThanOrEqual(y + 81);
    }
  });

  it('is taken off, its filter destroyed, when the cut becomes a stencil or goes', () => {
    const shown = view();
    shown.update([group()], CONTEXT);
    const [cut] = smoothCuts(first(shown));
    shown.update([group({ radius: [0, 0, 0, 0] })], CONTEXT);
    expect(smoothCuts(first(shown))).toEqual([]);
    expect(cut!.filters).toBeNull();
    shown.update([group()], CONTEXT);
    expect(smoothCuts(first(shown))).toHaveLength(1);
    shown.update([group({ clip: false })], CONTEXT);
    expect(smoothCuts(first(shown))).toEqual([]);
  });
});

describe('a rounded cut of what blends otherwise than normally', () => {
  const rect = (blend: RectFrame['blend']): RectFrame => ({ ...square(), blend });

  it('cuts a group with a sprite when everything in it blends normally', () => {
    const shown = view();
    shown.update(
      [group({ children: [rect('normal'), group({ children: [rect('normal')] })] })],
      CONTEXT,
    );
    expect(groupMask(shown)).toBeInstanceOf(Sprite);
  });

  for (const blend of ['add', 'multiply', 'screen'] as const) {
    it(`keeps the stencil, with rounded corners and no picture, for a child that blends by ${blend}`, () => {
      const shown = view();
      shown.update([group({ children: [rect('normal'), rect(blend)] })], CONTEXT);
      const mask = groupMask(shown);
      expect(mask).toBeInstanceOf(Graphics);
      expect((mask as Graphics).context.instructions.length).toBeGreaterThan(0);
      expect(recording.made).toHaveLength(0);
      expect(shapeTextures.count).toBe(0);
    });
  }

  it('keeps the stencil for a group that blends otherwise itself', () => {
    const shown = view();
    shown.update([group({ blend: 'multiply' })], CONTEXT);
    expect(groupMask(shown)).toBeInstanceOf(Graphics);
  });

  it('keeps the stencil for a node that blends otherwise deep in the group', () => {
    const shown = view();
    const deep = group({
      clip: false,
      children: [group({ clip: false, children: [rect('screen')] })],
    });
    shown.update([group({ children: [rect('normal'), deep] })], CONTEXT);
    expect(groupMask(shown)).toBeInstanceOf(Graphics);
    // The groups in it, which do not clip, have no cut of their own.
    const inner = (first(shown).children[0] as Container).children[1] as Container;
    expect(cutOf(inner)).toBeNull();
  });

  it('swaps the stencil and the sprite as a child’s blend changes, and lets go of every picture', () => {
    const start = shapeTextures.count;
    const shown = view();
    shown.update([group({ children: [rect('add')] })], CONTEXT);
    expect(groupMask(shown)).toBeInstanceOf(Graphics);
    shown.update([group({ children: [rect('normal')] })], CONTEXT);
    expect(groupMask(shown)).toBeInstanceOf(Sprite);
    expect(first(shown).children.some((child) => child.label === 'mask')).toBe(false);
    shown.update([group({ children: [rect('add')] })], CONTEXT);
    expect(groupMask(shown)).toBeInstanceOf(Graphics);
    expect(first(shown).children.some((child) => child.label === 'shape')).toBe(false);
    shapeTextures.clear();
    expect(shapeTextures.count).toBe(start);
  });

  for (const blend of ['add', 'multiply', 'screen'] as const) {
    it(`keeps the stencil for a picture that blends by ${blend}`, () => {
      const shown = view();
      shown.update([image({ blend })], CONTEXT);
      const mask = imageMask(shown);
      expect(mask).toBeInstanceOf(Graphics);
      expect((mask as Graphics).context.instructions.length).toBeGreaterThan(0);
      expect(recording.made).toHaveLength(0);
    });
  }
});

describe('the mask layer', () => {
  /** A cache that keeps nothing nobody shows: a picture let go of is destroyed at once. */
  function strictCache() {
    const destroyed: string[] = [];
    const textures = new ShapeTextures(
      () => 0,
      (plan) => {
        const texture = new Texture({ label: plan.key });
        const destroy = texture.destroy.bind(texture);
        texture.destroy = (...args) => {
          destroyed.push(plan.key);
          destroy(...args);
        };
        return texture;
      },
    );
    return { textures, destroyed };
  }

  it('holds one picture at a time and none after it goes', () => {
    const { textures, destroyed } = strictCache();
    const parent = new Container();
    const target = new Container();
    parent.addChild(target);
    const layer = new MaskLayer(parent, textures);
    layer.cut(target, 40, 30, [5, 5, 5, 5], 1, false);
    layer.cut(target, 40, 30, [5, 5, 5, 5], 1, false);
    expect(textures.count).toBe(1);
    layer.cut(target, 41, 30, [5, 5, 5, 5], 1, false);
    expect(textures.count).toBe(1);
    expect(destroyed).toHaveLength(1);
    layer.cut(target, 41, 30, [0, 0, 0, 0], 1, false);
    expect(textures.count).toBe(0);
    layer.cut(target, 41, 30, [5, 5, 5, 5], 2, false);
    expect(textures.count).toBe(1);
    layer.destroy();
    expect(textures.count).toBe(0);
    expect(cutOf(target)).toBeNull();
    expect(target.effects ?? []).toEqual([]);
    expect(parent.children).toEqual([target]);
  });

  it('lets go of a shared picture once, so that another layer keeps showing it', () => {
    const { textures, destroyed } = strictCache();
    const parent = new Container();
    const one = new Container();
    const other = new Container();
    parent.addChild(one, other);
    const first = new MaskLayer(parent, textures);
    const second = new MaskLayer(parent, textures);
    first.cut(one, 40, 30, [5, 5, 5, 5], 1, false);
    second.cut(other, 40, 30, [5, 5, 5, 5], 1, false);
    expect(textures.count).toBe(1);
    // The first layer goes through every way of letting go: a stencil, nothing, a new size, gone.
    first.cut(one, 40, 30, [5, 5, 5, 5], 1, true);
    first.uncut();
    first.cut(one, 40, 30, [5, 5, 5, 5], 1, false);
    first.cut(one, 41, 30, [5, 5, 5, 5], 1, false);
    first.destroy();
    expect(destroyed).not.toContain((cutOf(other) as Sprite).texture.label);
    expect((cutOf(other) as Sprite).texture.destroyed).toBe(false);
    second.destroy();
    expect(textures.count).toBe(0);
  });

  it('destroys its sprite before the cache may destroy the picture it shows', () => {
    const { textures } = strictCache();
    const parent = new Container();
    const layer = new MaskLayer(parent, textures);
    layer.cut(parent, 40, 30, [5, 5, 5, 5], 1, false);
    const sprite = cutOf(parent) as Sprite;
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
    layer.uncut();
    expect(order).toEqual(['sprite', 'texture']);
    expect(cutOf(parent)).toBeNull();
  });

  it('reads as the object it cuts with, through every change of kind, and as none after', () => {
    const { textures } = strictCache();
    const parent = new Container();
    const layer = new MaskLayer(parent, textures);
    layer.cut(parent, 40, 30, [5, 5, 5, 5], 1, false);
    expect(cutOf(parent)).toBeInstanceOf(Sprite);
    layer.cut(parent, 40, 30, [0, 0, 0, 0], 1, false);
    expect(cutOf(parent)).toBeInstanceOf(Graphics);
    expect(parent.children).toContain(cutOf(parent));
    layer.cut(parent, 40, 30, [5, 5, 5, 5], 1, true);
    expect(cutOf(parent)).toBeInstanceOf(Graphics);
    expect(textures.count).toBe(0);
    layer.cut(parent, 40, 30, [5, 5, 5, 5], 1, false);
    expect(cutOf(parent)).toBeInstanceOf(Sprite);
    layer.uncut();
    expect(cutOf(parent)).toBeNull();
    expect(parent.children).toEqual([]);
    layer.cut(parent, 40, 30, [5, 5, 5, 5], 1, false);
    expect(cutOf(parent)).toBeInstanceOf(Sprite);
    layer.destroy();
  });

  it('draws the stencil again for a box it cut with a sprite in between', () => {
    // The stencil and the sprite keep what each was drawn for apart: the box the stencil was last
    // drawn for is not taken for the box of the sprite that cut since.
    const { textures } = strictCache();
    const parent = new Container();
    const layer = new MaskLayer(parent, textures);
    layer.cut(parent, 40, 30, [5, 5, 5, 5], 1, true);
    layer.cut(parent, 60, 30, [5, 5, 5, 5], 1, false);
    layer.cut(parent, 60, 30, [5, 5, 5, 5], 1, true);
    const bounds = (cutOf(parent) as Graphics).getLocalBounds();
    expect([bounds.minX, bounds.minY, bounds.maxX, bounds.maxY]).toEqual([0, 0, 60, 30]);
    layer.destroy();
  });

  it('cuts a box of no size with an empty Graphics (nothing shows), with no picture', () => {
    const { textures } = strictCache();
    const parent = new Container();
    const layer = new MaskLayer(parent, textures);
    layer.cut(parent, 0, 30, [5, 5, 5, 5], 1, false);
    expect(cutOf(parent)).toBeInstanceOf(Graphics);
    expect((cutOf(parent) as Graphics).context.instructions).toHaveLength(0);
    expect(textures.count).toBe(0);
    layer.destroy();
  });
});
