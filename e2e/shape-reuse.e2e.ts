// Two renderers play a pack whose shapes keep taking each other's textures; every frame has the
// pixels of the same frame drawn from nothing.
import { validateStylePack } from '@ord/core';
import type { StylePackManifest } from '@ord/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ReuseRun } from '../packages/web/test/shape-reuse-harness/main.ts';
import { minimalPack } from '../packages/core/test/style-pack-fixtures.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';

type Json = Record<string, unknown>;

let harness: HarnessPage;

beforeAll(async () => {
  harness = await openHarness('shape-reuse-harness', 'window.__shapeReuse !== undefined');
}, 300_000);

afterAll(async () => {
  await harness?.close();
});

/** Moves with the time, between 15 and 105. */
const MOVING = '60 + 45 * sin(time / 40)';

/** Each covers 120 by 80 pixels at every time, so that any may be given the texture of any other. */
const SHAPES: readonly (readonly [name: string, node: Json])[] = [
  [
    'fill',
    {
      type: 'polygon',
      points: [
        [0, 0],
        [120, 0],
        [MOVING, 40],
        [120, 80],
        [0, 80],
      ],
      fill: '#ff8800',
    },
  ],
  [
    'translucent fill with a bevelled stroke',
    {
      type: 'polygon',
      points: [
        [2, 2],
        [118, 2],
        [118, 78],
        [MOVING, 60],
        [2, 78],
      ],
      fill: '#3388ff66',
      stroke: { width: 4, colour: '#ffffffaa', join: 'bevel' },
    },
  ],
  [
    'gradient',
    {
      type: 'polygon',
      points: [
        [0, 0],
        [MOVING, 20],
        [120, 0],
        [120, 80],
        [0, 80],
      ],
      fill: 'linear-gradient(135deg, #ff5577, #5577ff00)',
    },
  ],
  [
    'open line',
    {
      type: 'polygon',
      close: 'none',
      points: [
        [5, 5],
        [MOVING, 75],
        [115, 5],
      ],
      stroke: { width: 10, colour: '#ffd200', cap: 'round', join: 'round' },
    },
  ],
  [
    'rounded box with a stroke',
    {
      type: 'rect',
      width: 120,
      height: 80,
      radius: '5 + mod(time, 30)',
      fill: 'linear-gradient(90deg, #33cc66, #113322)',
      stroke: { width: 3, colour: '#ffffff' },
    },
  ],
  [
    'box with square corners and a stroke',
    {
      type: 'rect',
      width: 120,
      height: 80,
      radius: ['5 + mod(time, 30)', 0, 5, 0],
      fill: 'linear-gradient(0deg, #222244, #8899ff)',
      stroke: { width: 10, colour: '#ffffff' },
    },
  ],
  [
    'group cut to a rounded box',
    {
      type: 'group',
      width: 120,
      height: 80,
      clip: true,
      radius: '5 + mod(time, 35)',
      children: [{ type: 'rect', x: -20, y: -20, width: 160, height: 120, fill: '#cc44aa' }],
    },
  ],
];

const scene = {
  ...minimalPack(),
  formatVersion: 6,
  box: { width: 1440, height: 320, resize: 'scale' },
  root: SHAPES.flatMap(([, node], index) => {
    const x = 40 + 200 * index;
    return [
      { ...node, x, y: 40 },
      { ...node, x: x + 0.4, y: 180.3, rotate: 17, opacity: 0.7 },
    ];
  }),
} as unknown as StylePackManifest;

const TIMES = [0, 16, 33, 50, 66, 83, 100, 0, 116, 133, 50];

const play = (density: number, loseAt: number | null = null): Promise<ReuseRun> =>
  harness.page.evaluate(
    ([manifest, perPixel, times, lose]) =>
      window.__shapeReuse!.play(manifest, perPixel, times, lose),
    [scene, density, TIMES, loseAt] as const,
  );

describe('a shape drawn into a texture another one has left', () => {
  it('is played from a pack anyone could write', () => {
    const result = validateStylePack(structuredClone(scene), []);
    expect(result.ok ? [] : result.errors).toEqual([]);
  });

  for (const density of [1, 1.5]) {
    it(`has the pixels of one drawn into a new texture, at ${density}`, async () => {
      const run = await play(density);
      expect(run.wrong).toEqual([]);
      expect(run.frames).toBe(2 * TIMES.length);
      expect(run.partly).toBeGreaterThan(1000);
      expect(run.canvases, 'most shapes take a used texture').toBeLessThan(run.drawn / 2);
      expect(run.left).toEqual({ count: 0, bytes: 0 });
    }, 300_000);
  }

  it('is right after a renderer lost its context and another took its place', async () => {
    const run = await play(1, 4);
    expect(run.wrong).toEqual([]);
    expect(run.frames).toBe(2 * TIMES.length - 1);
    expect(run.left).toEqual({ count: 0, bytes: 0 });
  }, 300_000);
});
