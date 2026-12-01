// What drawing the smooth shapes of a style pack costs per frame, on a real renderer (the page of
// `packages/web/test/shape-edges-harness/`), at 1080p and 4K: a plain rounded bar whose width
// changes every frame, the same with a gradient fill, a polygon whose points change every frame,
// an ellipse whose width changes, and a large rounded panel whose gradient turns. The checks that
// do not depend on timing are the counts: the bar is one picture however its width changes (a
// nine-slice) and the others are drawn anew each frame.
// The milliseconds of every frame are written to test-results/e2e/shape-cost.json (and to
// ORD_LOOK_SHOTS_DIR) for a look at the 95th percentile.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Cost } from '../packages/web/test/shape-edges-harness/main.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import { screenshotDir } from './launch.ts';

const RUNS = 200;
let harness: HarnessPage;

beforeAll(async () => {
  harness = await openHarness('shape-edges-harness', 'window.__shapeEdges !== undefined');
}, 300_000);

afterAll(async () => {
  await harness?.close();
});

const percentile = (sorted: readonly number[], share: number): number =>
  sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)]!;

const summary = (cost: Cost) => ({
  canvases: cost.canvases,
  update: { median: percentile(cost.update, 0.5), p95: percentile(cost.update, 0.95) },
  frame: { median: percentile(cost.frame, 0.5), p95: percentile(cost.frame, 0.95) },
});

describe('the cost of the smooth shapes of a style pack', () => {
  const results: Record<string, unknown> = {};

  afterAll(async () => {
    const text = JSON.stringify(results, null, 1);
    for (const folder of [path.join(screenshotDir, 'shape-cost'), process.env.ORD_LOOK_SHOTS_DIR]) {
      if (folder === undefined) continue;
      await mkdir(folder, { recursive: true });
      await writeFile(path.join(folder, 'shape-cost.json'), text);
    }
  });

  for (const [name, density] of [
    ['1080p', 1],
    ['4K', 2],
  ] as const) {
    it(`draws a bar that changes width once, and the shapes that change each frame anew, at ${name}`, async () => {
      const cost = await harness.page.evaluate(([d, runs]) => window.__shapeEdges!.cost(d, runs), [
        density,
        RUNS,
      ] as const);
      results[name] = {
        bar: summary(cost.bar),
        gradient: summary(cost.gradient),
        panel: summary(cost.panel),
        polygon: summary(cost.polygon),
        ellipse: summary(cost.ellipse),
        kept: { bytes: cost.bytes },
      };
      console.info(`${name}: ${JSON.stringify(results[name])}`);
      // The bar's widths are all above the nine-slice's smallest size: one picture for all frames.
      expect(cost.bar.canvases).toBeLessThanOrEqual(2);
      // The others are a new picture each frame (the ellipse's width repeats every 50 frames).
      expect(cost.gradient.canvases).toBeGreaterThan(RUNS * 0.9);
      // A large panel whose gradient turns is a new, large picture each frame.
      expect(cost.panel.canvases).toBe(RUNS);
      expect(cost.polygon.canvases).toBe(RUNS);
      expect(cost.ellipse.canvases).toBeGreaterThanOrEqual(50);
      // Nothing is held after the shapes are gone but the pictures, within the share of the memory.
      expect(cost.bytes).toBeLessThan(192 * 1024 * 1024);
    });
  }
});
