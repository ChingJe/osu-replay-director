import { Container } from 'pixi.js';
import type { Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { MaskLayer } from '../src/render/pack/mask-layer.ts';
import { ShapeLayer } from '../src/render/pack/shape-layer.ts';
import { planShape, planSliced } from '../src/render/pack/shape-plan.ts';
import type { PolygonShape, RasterShape } from '../src/render/pack/shape-plan.ts';
import { rasterise } from '../src/render/pack/shape-raster.ts';
import { ShapeTextures } from '../src/render/pack/shape-textures.ts';
import { useRecordingCanvases } from './recording-canvas.ts';
import type { RecordedCanvas } from './recording-canvas.ts';

const canvases = useRecordingCanvases();

const RED = { kind: 'colour', r: 255, g: 0, b: 0, a: 1 } as const;
const CLEAR_BLUE = { kind: 'colour', r: 0, g: 0, b: 255, a: 0.3 } as const;
const SIDE = 40;

/** A polygon that covers `SIDE` by `SIDE` pixels, whatever `at` (0 to `SIDE`) is. */
function polygon(at: number, more: Partial<PolygonShape>): PolygonShape {
  return {
    kind: 'polygon',
    width: SIDE,
    height: SIDE,
    points: [0, 0, SIDE, 0, at, SIDE, 0, SIDE],
    closed: true,
    fill: RED,
    stroke: null,
    ...more,
  };
}

const kinds: readonly ((at: number) => RasterShape)[] = [
  (at) => polygon(at, {}),
  (at) =>
    polygon(at, {
      fill: {
        kind: 'gradient',
        angle: 45,
        stops: [
          { offset: 0, colour: RED },
          { offset: 1, colour: CLEAR_BLUE },
        ],
      },
    }),
  (at) =>
    polygon(at, {
      points: [5, 5, SIDE - 5, 5, 5 + (at * (SIDE - 10)) / SIDE, SIDE - 5],
      fill: CLEAR_BLUE,
      stroke: { width: 10, colour: RED, cap: 'round', join: 'round' },
    }),
  (at) => ({
    kind: 'box',
    width: SIDE,
    height: SIDE,
    radius: [at / 4, 2, 2, 2],
    fill: CLEAR_BLUE,
    stroke: { width: 2, colour: RED, align: 'inward' },
    shadow: null,
  }),
];

const recorded = (texture: Texture): RecordedCanvas =>
  texture.source.resource as unknown as RecordedCanvas;

const paintedOn = (texture: Texture): string => JSON.stringify(recorded(texture).painted);

const freshlyPainted = (shape: RasterShape): string =>
  paintedOn(rasterise(planSliced(shape, 1) ?? planShape(shape, 1)));

/** The same numbers in every run, 0 to 1. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('a texture drawn into again', () => {
  it('holds the new shape alone, drawn as into a new one, and is uploaded again', () => {
    const shapes = kinds.flatMap((kind) => [kind(10), kind(30)]);
    for (const before of shapes) {
      for (const shape of shapes) {
        const used = rasterise(planShape(before, 1));
        const canvas = recorded(used);
        let uploads = 0;
        used.source.on('update', () => uploads++);
        const plan = planShape(shape, 1);
        expect(rasterise(plan, used)).toBe(used);
        expect(recorded(used)).toBe(canvas);
        expect(paintedOn(used)).toBe(paintedOn(rasterise(plan)));
        expect(uploads).toBe(1);
        expect(used.label).toBe(plan.key);
      }
    }
  });

  it('never is one that a shape or a cut shows, whatever comes and goes', () => {
    const next = numbers(7);
    const textures = new ShapeTextures(() => 20 * 42 * 42 * 8);
    const views = Array.from({ length: 12 }, () => {
      const parent = new Container();
      return { parent, layer: new ShapeLayer(parent, textures), shown: null as RasterShape | null };
    });
    const cuts = Array.from({ length: 3 }, () => {
      const parent = new Container();
      return { parent, mask: new MaskLayer(parent, textures), radius: 0 };
    });
    for (let step = 0; step < 2000; step++) {
      const view = views[Math.floor(next() * views.length)]!;
      if (next() < 0.1) {
        view.layer.useGraphics();
        view.shown = null;
      } else {
        view.shown = kinds[Math.floor(next() * kinds.length)]!(Math.floor(next() * 8) * 5);
        view.layer.useRaster(view.shown, 1);
      }
      const cut = cuts[step % cuts.length]!;
      cut.radius = 1 + Math.floor(next() * 10);
      const { parent, mask, radius } = cut;
      mask.cut(parent, SIDE, SIDE, [radius, radius, radius, radius], 1, false);

      for (const { parent: shownIn, shown } of views) {
        if (shown === null) continue;
        const sprite = shownIn.children[1] as Sprite;
        expect(paintedOn(sprite.texture)).toBe(freshlyPainted(shown));
      }
      for (const { parent: cutIn, radius: corner } of cuts) {
        if (corner === 0) continue;
        const sprite = cutIn.children[0] as Sprite;
        const [paint] = recorded(sprite.texture).painted;
        expect(paint!.path[0]!.args).toEqual([0, 0, SIDE, SIDE, corner, corner, corner, corner]);
      }
      canvases.made.length = 0;
    }
    for (const { layer } of views) layer.destroy();
    for (const { mask } of cuts) mask.destroy();
    textures.clear();
    expect(textures.count).toBe(0);
    expect(textures.bytes).toBe(0);
  });
});
