/**
 * The radial gradient, the geometry both kinds of gradient are drawn by, and the blur of an
 * image: how each is written and checked, what the frame says of it, and the limits.
 */
import { describe, expect, it } from 'vitest';
import { radialLayout, stopPositions } from '../src/style-packs/run/gradient-geometry.ts';
import type { GradientStop, RadialGradient } from '../src/style-packs/run/values.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

function problems(root: Json[], extra: Json = {}): string[] {
  const result = validateStylePack({ ...minimalPack(), ...extra, root }, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

function fillOf(fill: string) {
  const manifest = packWith({ root: [{ type: 'rect', width: 10, height: 10, fill }] });
  return only(frameOf(manifest), 'rect').fill;
}

const stop = (r: number, at: number | null): GradientStop => ({
  colour: { kind: 'colour', r, g: 0, b: 0, a: 1 },
  at,
});

describe('radial-gradient()', () => {
  it('is a round gradient with its stops and their positions as shares of the radius', () => {
    const fill = fillOf('radial-gradient(circle, #00000000 55%, #000000b3 130%)');
    expect(fill).toEqual({
      kind: 'gradient',
      radial: true,
      stops: [
        { colour: { kind: 'colour', r: 0, g: 0, b: 0, a: 0 }, at: 0.55 },
        { colour: { kind: 'colour', r: 0, g: 0, b: 0, a: 0xb3 / 255 }, at: 1.3 },
      ],
    });
  });

  it('leaves the position of a stop that has none to its neighbours', () => {
    const fill = fillOf('radial-gradient(circle, #fff, #888, #000 100%)');
    expect(fill).toMatchObject({ radial: true });
    expect((fill as RadialGradient).stops.map((one) => one.at)).toEqual([null, null, 1]);
  });

  it('does not change the linear gradient: it has an angle and no `radial`', () => {
    const fill = fillOf('linear-gradient(90deg, #fff, #000 80%)');
    expect(fill).toMatchObject({ kind: 'gradient', angle: 90 });
    expect(fill).not.toHaveProperty('radial');
  });

  it('is read from an expression for a stop', () => {
    const manifest = packWith({
      params: [{ key: 'c', label: 'C', kind: 'colour', default: '#112233' }],
      root: [
        { type: 'rect', width: 4, height: 4, fill: 'radial-gradient(circle, var(--c), #000)' },
      ],
    });
    const { fill } = only(
      frameOf(manifest, { params: { c: { kind: 'colour', r: 1, g: 2, b: 3, a: 1 } } }),
      'rect',
    );
    expect(fill).toMatchObject({ radial: true, stops: [{ colour: { r: 1, g: 2, b: 3 } }, {}] });
  });

  it('is refused without the word circle, with fewer than two stops or with a stop that is no colour', () => {
    const fill = (value: string): string[] =>
      problems([{ type: 'rect', width: 1, height: 1, fill: value }]);
    expect(fill('radial-gradient(circle, #fff, #000)')).toEqual([]);
    expect(fill('radial-gradient(#fff, #000)')).toEqual([
      'root[0].fill: calls radial-gradient() without "circle" first',
    ]);
    expect(fill('radial-gradient(circle)')).toEqual([
      'root[0].fill: calls radial-gradient() with fewer than two colours',
    ]);
    expect(fill('radial-gradient(circle, #fff)')).toEqual([
      'root[0].fill: calls radial-gradient() with fewer than two colours',
    ]);
    expect(fill('radial-gradient(circle, #fff, 3)')).toEqual([
      'root[0].fill: has a gradient stop that is not a colour',
    ]);
    expect(fill('radial-gradient(90deg, #fff, #000)')).toEqual([
      'root[0].fill: calls radial-gradient() without "circle" first',
    ]);
  });

  it('does not make circle a value a pack can read', () => {
    expect(problems([{ type: 'text', text: 'a', colour: 'circle' }])).toEqual([
      'root[0].colour: "circle" is not a value a style pack can read',
    ]);
  });

  it('is a gradient for a fill or a colour, and nothing else', () => {
    expect(
      problems([
        {
          type: 'rect',
          width: 1,
          height: 1,
          stroke: { width: 1, colour: 'radial-gradient(circle, #fff, #000)' },
        },
      ]),
    ).toEqual(['root[0].stroke.colour: is gradient, where colour is wanted']);
  });
});

describe('the geometry of gradients', () => {
  it('has a radial gradient reach the box’s farthest corner', () => {
    const stops = [stop(1, 0), stop(2, 1)];
    expect(radialLayout(stops, 1280, 720).radius).toBeCloseTo(Math.hypot(640, 360), 9);
    expect(radialLayout(stops, 6, 8).radius).toBe(5);
    expect(radialLayout(stops, 0, 0).radius).toBe(0);
  });

  it('spreads the stops that have no position between the ones that have', () => {
    expect(stopPositions([stop(1, null), stop(2, null), stop(3, null)])).toEqual([0, 0.5, 1]);
    expect(stopPositions([stop(1, 0.2), stop(2, null), stop(3, null), stop(4, 0.8)])).toEqual([
      0.2, 0.4, 0.6000000000000001, 0.8,
    ]);
    expect(stopPositions([stop(1, null), stop(2, 0.5), stop(3, null)])).toEqual([0, 0.5, 1]);
    expect(stopPositions([stop(1, 0.25), stop(2, 0.75)])).toEqual([0.25, 0.75]);
  });

  it('keeps the radius of the box when no stop is beyond it', () => {
    const layout = radialLayout([stop(1, 0), stop(2, 0.5), stop(3, 1)], 6, 8);
    expect(layout.radius).toBe(5);
    expect(layout.offsets).toEqual([0, 0.5, 1]);
  });

  it('makes the radius longer for a position above 100 % and spreads the offsets over it', () => {
    const layout = radialLayout([stop(1, null), stop(2, 0.55), stop(3, 1.3)], 6, 8);
    expect(layout.radius).toBeCloseTo(6.5, 9);
    expect(layout.offsets[0]).toBe(0);
    expect(layout.offsets[1]).toBeCloseTo(0.55 / 1.3, 9);
    expect(layout.offsets[2]).toBe(1);
  });

  it('takes a position below 0 as 0, and one before the stop before it as that one’s', () => {
    expect(radialLayout([stop(1, -0.5), stop(2, 0.8), stop(3, 0.3)], 6, 8).offsets).toEqual([
      0, 0.8, 0.8,
    ]);
  });
});

describe('the blur of an image', () => {
  const image = (blur?: unknown, extra: Json = {}): Json => ({
    type: 'image',
    src: 'beatmap.background',
    width: 10,
    height: 10,
    ...(blur === undefined ? {} : { blur }),
    ...extra,
  });
  const PICTURE = { kind: 'image', source: 'beatmap', id: 'background' } as const;
  const frameBlur = (blur?: unknown) =>
    only(
      frameOf(packWith({ root: [image(blur)] }), { values: { 'beatmap.background': PICTURE } }),
      'image',
    );

  it('is on the frame when it is above 0, and left out otherwise', () => {
    expect(frameBlur(12).blur).toBe(12);
    expect(frameBlur().blur).toBeUndefined();
    expect(frameBlur(0)).not.toHaveProperty('blur');
    expect(frameBlur('0 - 3')).not.toHaveProperty('blur');
  });

  it('is held to 64 reference px when drawn, and refused above it when written out', () => {
    expect(frameBlur('100').blur).toBe(64);
    expect(problems([image(64)])).toEqual([]);
    expect(problems([image(65)])).toEqual(['root[0].blur: 65 is outside 0–64']);
    expect(problems([image(-1)])).toEqual(['root[0].blur: -1 is outside 0–64']);
  });

  it('is read from an expression', () => {
    const manifest = packWith({
      params: [{ key: 'b', label: 'B', kind: 'number', default: 8, min: 0, max: 30, step: 1 }],
      root: [image('var(--b) * 2')],
    });
    const frame = frameOf(manifest, {
      params: { b: 8 },
      values: { 'beatmap.background': PICTURE },
    });
    expect(only(frame, 'image').blur).toBe(16);
  });

  it('is limited to four images in a pack', () => {
    const many = (count: number): Json[] => Array.from({ length: count }, () => image(4));
    expect(problems(many(4))).toEqual([]);
    expect(problems(many(5))).toEqual(['root: has 5 images with a blur, more than 4']);
    // Images without a blur cost nothing, and a blur counts where it is written, in a group too.
    expect(problems([...many(3), image(), { type: 'group', children: [image(2)] }])).toEqual([]);
    expect(problems([...many(4), { type: 'group', children: [image(2)] }])).toEqual([
      'root: has 5 images with a blur, more than 4',
    ]);
  });

  it('counts every item of a repeat', () => {
    const repeated = (max: number): Json => ({
      type: 'repeat',
      each: 'play.modList',
      max,
      item: image(4),
    });
    expect(problems([repeated(4)])).toEqual([]);
    expect(problems([repeated(5)])).toEqual(['root: has 5 images with a blur, more than 4']);
    expect(problems([repeated(200)])).toEqual(['root: has 200 images with a blur, more than 4']);
    expect(problems([repeated(2), repeated(3)])).toEqual([
      'root: has 5 images with a blur, more than 4',
    ]);
  });

  it('cannot be animated', () => {
    expect(
      problems([image(4, { animations: [{ keyframes: 'k', on: 'hit', duration: 100 }] })], {
        keyframes: { k: { '0%': { blur: 0 }, '100%': { blur: 10 } } },
      }),
    ).toContain('keyframes.k.0%.blur: blur cannot be animated');
  });
});
