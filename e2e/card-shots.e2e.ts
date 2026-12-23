// Draws the player and beatmap cards at chosen moments of their own time, with the made-up
// sample play and pictures, and saves the frames as PNG files, to be looked at (and compared
// with a design). Runs only when ORD_CARD_SHOTS_DIR names a folder to write to; there it also
// reads `pictures.json` (data URLs for `avatar`, `background`, `cover` and `badges`), made-up
// pictures being drawn when it is not there. The moments are listed below.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_STYLES, REFERENCE_FRAMES } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, it } from 'vitest';
import type { CardShot, ShotPictures } from '../packages/web/test/card-shot-harness/main.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import { VERTICAL_LOOKS } from '../packages/core/test/vertical-fixtures.ts';
import { LOOK_IDS } from '../packages/core/src/theme/looks.ts';

const outDir = process.env.ORD_CARD_SHOTS_DIR;

/** A made-up picture: a sky over two hills, in the tone of `hue`. */
function scenery(hue: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><rect width="1600" height="900" fill="hsl(${hue},45%,22%)"/><circle cx="1040" cy="520" r="150" fill="hsl(${(hue + 40) % 360},70%,68%)"/><polygon points="0,640 520,600 1100,620 1600,590 1600,900 0,900" fill="hsl(${hue},40%,14%)"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const MADE_UP: ShotPictures = {
  avatar: scenery(40),
  background: scenery(300),
  cover: scenery(205),
  badges: [20, 120, 200, 280].map(scenery),
};

/** The looks of the cards, in the order of their packs. */

/** The moments and plays that are drawn, named like the files: `<look>-<card>-<play>-<ms>`. */
const SHOTS: readonly {
  card: 'playerCard' | 'beatmapCard' | 'results';
  variant: CardShot['variant'];
  times: number[];
}[] = [
  { card: 'playerCard', variant: 'online', times: [700, 2400] },
  { card: 'playerCard', variant: 'offline', times: [2400] },
  { card: 'beatmapCard', variant: 'online', times: [700, 2400] },
  { card: 'results', variant: 'online', times: [1925, 2400] },
  { card: 'results', variant: 'failed', times: [2400] },
];

/** The natural length of each card's pack. */
const NATURAL = { playerCard: 4500, beatmapCard: 4500, results: 7000 };

describe.skipIf(outDir === undefined)('the new cards drawn at chosen moments', () => {
  let harness: HarnessPage;
  let page: Page;

  beforeAll(async () => {
    await mkdir(outDir!, { recursive: true });
    harness = await openHarness('card-shot-harness', 'window.__cardShots !== undefined');
    page = harness.page;
  }, 300_000);

  afterAll(async () => {
    await harness?.close();
  });

  it('writes a picture of each', async () => {
    let pictures = MADE_UP;
    try {
      pictures = JSON.parse(
        await readFile(path.join(outDir!, 'pictures.json'), 'utf8'),
      ) as ShotPictures;
    } catch {
      // The made-up pictures.
    }
    const draw = async (shot: CardShot, name: string): Promise<void> => {
      const url = await page.evaluate((given) => window.__cardShots!.draw(given), shot);
      const data = url.slice(url.indexOf(',') + 1);
      await writeFile(path.join(outDir!, name), Buffer.from(data, 'base64'));
    };
    for (const look of LOOK_IDS) {
      for (const { card, variant, times } of SHOTS) {
        for (const sceneTime of times) {
          await draw(
            {
              pack: `builtin:${card}.${look}`,
              variant,
              preset: `builtin:${look}`,
              sceneTime,
              duration: NATURAL[card],
              width: 1920,
              height: 1080,
              pictures,
            },
            `ours-${look}-${card}-${variant}-${sceneTime}.png`,
          );
        }
      }
    }
    for (const look of VERTICAL_LOOKS) {
      for (const { card, variant, times } of SHOTS) {
        const pack = `builtin:${card}.${look}-vertical`;
        if (BUILTIN_STYLES.get(pack) === undefined) continue;
        for (const sceneTime of times) {
          await draw(
            {
              pack,
              variant,
              preset: `builtin:${look}-vertical`,
              sceneTime,
              duration: NATURAL[card],
              ...REFERENCE_FRAMES.vertical,
              pictures,
            },
            `ours-${look}-vertical-${card}-${variant}-${sceneTime}.png`,
          );
        }
      }
    }
    // Hairline writes in the theme's text colour straight on the background: on a pale one the
    // text turns dark.
    for (const card of ['playerCard', 'beatmapCard', 'results'] as const) {
      await draw(
        {
          pack: `builtin:${card}.hairline`,
          variant: 'online',
          preset: 'builtin:hairline',
          sceneTime: 2400,
          duration: NATURAL[card],
          width: 1920,
          height: 1080,
          pictures,
          bright: true,
        },
        `ours-hairline-${card}-bright-2400.png`,
      );
    }
  }, 300_000);
});
