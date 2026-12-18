// What the pictures of the smooth shapes of the built-in styles take, at 1080p and at 4K: every
// card, set and thumbnail case the look checks draw (the extreme data set among them) is drawn
// with the real `PackRenderer` at both, and the bytes the cache of the pictures holds once each
// moment is drawn are kept (the peak of a case is the largest of its moments, with what the case's
// earlier moments left in the cache). The table goes to test-results/e2e/shape-memory.json (and to
// ORD_LOOK_SHOTS_DIR). The checks are that an ordinary card holds no more than its ceiling, and that the shapes of a card are pictures at all.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lookCases } from '../packages/core/test/look-cases.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import type { CardRequest } from '../test-support/look-request.ts';
import { screenshotDir } from './launch.ts';

/**
 * What an ordinary card may hold live, bytes (texture and canvas both counted). The pictures' share
 * of the media memory is 192 MiB at its default limit; a picture a view shows is kept whatever the
 * share is, so this is the card's own size: the largest card at 4K is about 210 MiB.
 */
const CARD_CEILING_BYTES = 256 * 1024 * 1024;

/** The most pictures of shapes a card may draw over its entrance (see the check that uses it). */
const MOST_PICTURES_OF_AN_ENTRANCE = 30;

let harness: HarnessPage;

beforeAll(async () => {
  harness = await openHarness('card-shot-harness', 'window.__lookChecks !== undefined');
}, 300_000);

afterAll(async () => {
  await harness?.close();
});

/** Every card pack's first ordinary case, drawn over its whole length frame by frame (60 a second). */
function entranceRequests(): { look: string; where: string; request: CardRequest }[] {
  const seen = new Set<string>();
  const found: { look: string; where: string; request: CardRequest }[] = [];
  for (const entry of lookCases()) {
    if (entry.surface !== 'card' || entry.tier !== 'ordinary' || seen.has(entry.pack)) continue;
    seen.add(entry.pack);
    const { request } = entry;
    if (request.surface !== 'card') continue;
    const times: Record<string, number> = {};
    for (let at = 0, frame = 0; at <= request.length; at = (++frame * 1000) / 60) {
      times[`frame-${frame}`] = at;
    }
    found.push({
      look: entry.pack.replace('builtin:', ''),
      where: entry.where,
      request: { ...request, times },
    });
  }
  return found;
}

interface Row {
  readonly surface: string;
  readonly look: string;
  readonly pack: string;
  readonly where: string;
  readonly tier: string;
  readonly bytes: number;
  readonly count: number;
  readonly largest: { readonly key: string; readonly bytes: number }[];
}

describe('the memory of the smooth shapes of the built-in styles', () => {
  for (const [name, density] of [
    ['1080p', 1],
    ['4K', 2],
  ] as const) {
    it(`keeps an ordinary card within its memory ceiling at ${name}`, async () => {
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
          tier: found.tier,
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
      // The extreme data set may take more; the cards as they are in a video fit the ceiling.
      const ordinary = rows.filter((row) => row.surface === 'card' && row.tier === 'ordinary');
      expect(ordinary.length).toBeGreaterThan(0);
      const over = ordinary
        .filter((row) => row.bytes > CARD_CEILING_BYTES)
        .map((row) => `${row.pack} ${row.where}: ${mib(row.bytes)} MiB`);
      expect(over, `ordinary cards over ${mib(CARD_CEILING_BYTES)} MiB at ${name}`).toEqual([]);
    }, 900_000);
  }
});

describe('the pictures of a card while its elements enter', () => {
  for (const [name, density] of [
    ['1080p', 1],
    ['4K', 2],
  ] as const) {
    it(`draws a few pictures for what pops, grows or wipes in, at ${name}`, async () => {
      const rows = [];
      for (const found of entranceRequests()) {
        const moments = await harness.page.evaluate(
          ([request, options]) => window.__lookChecks!.run(request, options),
          [found.request, { pictures: false, density }] as const,
        );
        const last = moments[moments.length - 1]!;
        rows.push({
          look: found.look,
          frames: moments.length,
          // Pictures drawn over the whole entrance, and the most the cache held at a moment.
          made: last.shapes.made,
          peakBytes: Math.max(...moments.map((moment) => moment.shapes.bytes)),
          peakCount: Math.max(...moments.map((moment) => moment.shapes.count)),
          largest: moments.reduce((most, moment) =>
            moment.shapes.bytes > most.shapes.bytes ? moment : most,
          ).shapes.largest,
        });
      }
      for (const folder of [
        path.join(screenshotDir, 'shape-memory'),
        process.env.ORD_LOOK_SHOTS_DIR,
      ]) {
        if (folder === undefined) continue;
        await mkdir(folder, { recursive: true });
        await writeFile(path.join(folder, `shape-pop-${name}.json`), JSON.stringify(rows, null, 1));
      }
      console.info(
        `${name}: ${rows
          .map(
            (row) =>
              `${row.look} ${row.made} pictures in ${row.frames} frames, peak ${(row.peakBytes / 1024 / 1024).toFixed(1)} MiB`,
          )
          .join('; ')}`,
      );
      expect(rows.length).toBeGreaterThan(0);
      expect(
        rows.filter((row) => row.made === 0).map((row) => row.look),
        'looks whose entrance draws no picture',
      ).toEqual([]);
      // A card draws the pictures of its distinct shapes once and a few more for the sizes a
      // popping group passes through (the density ladder: about three each). Measured: 1 to 23
      // pictures, the results cards (whose grade circle pops) the most. Drawn at the density of
      // every frame instead, the results cards made 67 to 101 (the other cards are the same as
      // now), so the bound sits between the two.
      expect(
        rows
          .filter((row) => row.made > MOST_PICTURES_OF_AN_ENTRANCE)
          .map((row) => `${row.look}: ${row.made} pictures over ${row.frames} frames`),
        `looks drawing more than ${MOST_PICTURES_OF_AN_ENTRANCE} pictures over their entrance`,
      ).toEqual([]);
    }, 900_000);
  }
});
