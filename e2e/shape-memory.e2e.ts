// What the pictures of the smooth shapes of the built-in styles take, at 1080p and at 4K: every
// card, set and thumbnail case the look checks draw (the extreme data set among them) is drawn
// with the real `PackRenderer` at both, and the bytes the cache of the pictures holds once each
// moment is drawn are kept (the peak of a case is the largest of its moments, with what the case's
// earlier moments left in the cache). The table goes to test-results/e2e/shape-memory.json (and to
// ORD_LOOK_SHOTS_DIR). The checks are that every case fits the share of the media memory the
// pictures have at the default limit, and that the shapes of a card are pictures at all.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lookCases } from '../packages/core/test/look-cases.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import { screenshotDir } from './launch.ts';

/** The pictures' share of the media memory at its default limit: 1536 MiB / 16. */
const SHARE_BYTES = 96 * 1024 * 1024;

let harness: HarnessPage;

beforeAll(async () => {
  harness = await openHarness('card-shot-harness', 'window.__lookChecks !== undefined');
}, 300_000);

afterAll(async () => {
  await harness?.close();
});

interface Row {
  readonly surface: string;
  readonly look: string;
  readonly pack: string;
  readonly where: string;
  readonly bytes: number;
  readonly count: number;
  readonly largest: { readonly key: string; readonly bytes: number }[];
}

describe('the memory of the smooth shapes of the built-in styles', () => {
  for (const [name, density] of [
    ['1080p', 1],
    ['4K', 2],
  ] as const) {
    it(`fits the share of the media memory in every case at ${name}`, async () => {
      const rows: Row[] = [];
      for (const found of lookCases()) {
        const moments = await harness.page.evaluate(
          ([request, options]) => window.__lookChecks!.run(request, options),
          [found.request, { pictures: false, density }] as const,
        );
        rows.push({
          surface: found.surface,
          look: found.look,
          pack: found.pack,
          where: found.where,
          bytes: Math.max(...moments.map((moment) => moment.shapes.bytes)),
          count: Math.max(...moments.map((moment) => moment.shapes.count)),
          largest: moments.reduce((most, moment) =>
            moment.shapes.bytes > most.shapes.bytes ? moment : most,
          ).shapes.largest,
        });
      }
      const peak = (surface: string): Row =>
        rows
          .filter((row) => row.surface === surface)
          .reduce((most, row) => (row.bytes > most.bytes ? row : most));
      const summary = {
        density,
        cases: rows.length,
        peakCard: peak('card'),
        peakHud: peak('hud'),
        peakThumbnail: peak('thumbnail'),
        rows,
      };
      for (const folder of [
        path.join(screenshotDir, 'shape-memory'),
        process.env.ORD_LOOK_SHOTS_DIR,
      ]) {
        if (folder === undefined) continue;
        await mkdir(folder, { recursive: true });
        await writeFile(
          path.join(folder, `shape-memory-${name}.json`),
          JSON.stringify(summary, null, 1),
        );
      }
      const mib = (bytes: number): string => (bytes / 1024 / 1024).toFixed(2);
      console.info(
        `${name}: ${rows.length} cases; peak card ${mib(summary.peakCard.bytes)} MiB (${summary.peakCard.count} pictures, ${summary.peakCard.pack} ${summary.peakCard.where}), ` +
          `HUD ${mib(summary.peakHud.bytes)} MiB, thumbnail ${mib(summary.peakThumbnail.bytes)} MiB`,
      );
      expect(summary.peakCard.count, 'the shapes of a card are pictures').toBeGreaterThan(0);
      expect(Math.max(...rows.map((row) => row.bytes))).toBeLessThanOrEqual(SHARE_BYTES);
    }, 900_000);
  }
});
