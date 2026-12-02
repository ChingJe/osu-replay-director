// Screenshots of the scenes (player card, beatmap card, results, failed and passed) and of
// the failure effects, drawn with made-up data (`test-support/scene-data.ts`) on a page of their
// own (`packages/web/test/scene-harness/`), built with Vite and opened in Electron. A card of each
// kind is drawn in one look, with and without the osu! API and for a passed and a failed play; the
// pictures are kept in `test-results/e2e/scenes/` to be looked at. The checks here are what can be
// told without looking: a scene is the same picture every time it is drawn at the same instant,
// and leaving out the online data changes the picture.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FailureShot, SceneShot } from '../packages/web/test/scene-harness/main.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import { screenshotDir } from './launch.ts';

const outDir = path.join(screenshotDir, 'scenes');

let harness: HarnessPage;
let page: Page;
let pageErrors: string[];

beforeAll(async () => {
  harness = await openHarness('scene-harness', 'window.__sceneHarness !== undefined');
  ({ page, errors: pageErrors } = harness);
  await mkdir(outDir, { recursive: true });
});

afterAll(async () => {
  await harness?.close();
});

async function save(name: string, dataUrl: string): Promise<void> {
  const data = dataUrl.slice(dataUrl.indexOf(',') + 1);
  await writeFile(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
}

function scene(shot: SceneShot): Promise<string> {
  return page.evaluate((s) => window.__sceneHarness!.scene(s), shot);
}

function compare(
  a: string,
  b: string,
): Promise<{ pixels: number; most: number; where: [number, number][] }> {
  return page.evaluate(([x, y]) => window.__sceneHarness!.compare(x!, y!), [a, b]);
}

function failure(shot: FailureShot): Promise<string> {
  return page.evaluate((s) => window.__sceneHarness!.failure(s), shot);
}

const FULL_HD = { width: 1920, height: 1080 };

/** A shot of a card once everything has appeared (its settle time, before the fade-out). */
function settledShot(
  kind: SceneShot['kind'],
  options: Partial<SceneShot> & Pick<SceneShot, 'online' | 'failed'>,
): SceneShot {
  return {
    kind,
    sceneTime: kind === 'results' ? 2400 : 2500,
    duration: kind === 'results' ? 7000 : 4500,
    background: true,
    ...FULL_HD,
    ...options,
  };
}

/**
 * One look for each kind of card, a different one each: that the page draws a look's card with and
 * without the API and for a failed play, with no error, is shown here once per kind. Every look of
 * every card, in each state the unit tests check, is drawn by the text-box checks
 * (`look-checks.e2e.ts`).
 */
const CARDS: { kind: SceneShot['kind']; look: string }[] = [
  { kind: 'playerCard', look: 'arc' },
  { kind: 'beatmapCard', look: 'block' },
  { kind: 'results', look: 'hairline' },
];

describe('scenes', () => {
  it('draws a card of each kind with and without the API, passed and failed', async () => {
    for (const { kind, look } of CARDS) {
      const styleId = `builtin:${kind}.${look}`;
      const pictures: string[] = [];
      for (const [online, failed] of [
        [true, false],
        [false, false],
        [true, true],
      ] as const) {
        const picture = await scene(
          settledShot(kind, { online, failed, styleId, preset: `builtin:${look}` }),
        );
        await save(
          `${kind}-${look}-${online ? 'api' : 'offline'}${failed ? '-failed' : ''}`,
          picture,
        );
        pictures.push(picture);
      }
      // Leaving out the website's data changes the card (a card with none draws what it can).
      const same = await compare(pictures[0]!, pictures[1]!);
      expect(same.pixels, styleId).toBeGreaterThan(1000);
    }
    expect(pageErrors).toEqual([]);
  });

  it('draws a failed play\u2019s strain graph coloured up to the fail point and grey after it', async () => {
    // The Arc results: the graph of the left column (x 80-760, fill from y 440 to 676); the play
    // failed at 70 % of the map, so the line stands at x 556. The graph stands where the player's
    // best scores are not known (the best scores take its place when they are).
    const played: [number, number] = [300, 660];
    const rest: [number, number] = [650, 660];
    const marker: [number, number] = [556, 600];
    const sample = (picture: string): Promise<number[][]> =>
      page.evaluate(([shot, at]) => window.__sceneHarness!.sample(shot, at), [
        picture,
        [played, rest, marker],
      ] as [string, [number, number][]]);
    const options = { online: false, styleId: 'builtin:results.arc', preset: 'builtin:arc' };
    const failed = await scene(settledShot('results', { ...options, failed: true }));
    const passed = await scene(settledShot('results', { ...options, failed: false }));
    const [left, right, line] = (await sample(failed)) as [number[], number[], number[]];
    const detail = JSON.stringify({ left, right, line });
    // Red before the fail point (red well above green and blue), nearly grey after it, and a
    // red line on the point.
    expect(left[0]! - Math.max(left[1]!, left[2]!), `played part ${detail}`).toBeGreaterThan(20);
    expect(Math.max(...right) - Math.min(...right), `rest ${detail}`).toBeLessThan(30);
    expect(line[0]! - Math.max(line[1]!, line[2]!), `fail line ${detail}`).toBeGreaterThan(60);
    // A passed play's graph is in the accent colour all along, with no fail line.
    const [ahead, , passedLine] = (await sample(passed)) as [number[], number[], number[]];
    expect(
      ahead[0]! - Math.max(ahead[1]!, ahead[2]!),
      `passed ${JSON.stringify(ahead)}`,
    ).toBeLessThan(10);
    expect(
      passedLine[0]! - Math.max(passedLine[1]!, passedLine[2]!),
      `passed line ${JSON.stringify(passedLine)}`,
    ).toBeLessThan(40);
    expect((await compare(failed, passed)).pixels).toBeGreaterThan(1000);
    expect(pageErrors).toEqual([]);
  });

  it('is the same picture every time at the same instant', async () => {
    const shot = settledShot('results', { online: true, failed: false, sceneTime: 2600 });
    const first = await scene(shot);
    const second = await scene(shot);

    // The scene is a function of its time: two drawings of it are the same picture, pixel for
    // pixel (the text canvases are drawn in software, as the video draws them; on a canvas the
    // GPU accelerates, a large letter's edges differ by a level in a few pixels, and how many
    // depends on what was drawn before).
    const same = await compare(first, second);
    expect(same.pixels, JSON.stringify(same.where)).toBe(0);
    expect(same.most).toBe(0);
    const later = await compare(first, await scene({ ...shot, sceneTime: 1500 }));
    expect(later.pixels).toBeGreaterThan(1000);
  });

  it('shows the scene appearing and a short scene compressed', async () => {
    for (const sceneTime of [250, 600, 1200, 1925]) {
      await save(
        `results-at-${sceneTime}`,
        await scene(settledShot('results', { online: true, failed: false, sceneTime })),
      );
    }
    // A 2 s results scene shows everything by its end, like a long one.
    await save(
      'results-short-2000',
      await scene(
        settledShot('results', { online: true, failed: false, sceneTime: 1580, duration: 2000 }),
      ),
    );
    await save(
      'player-card-720p',
      await scene(
        settledShot('playerCard', { online: true, failed: false, width: 1280, height: 720 }),
      ),
    );
    await save(
      'player-card-no-background',
      await scene(settledShot('playerCard', { online: false, failed: false, background: false })),
    );
    expect(pageErrors).toEqual([]);
  });

  it('draws the failure effects over the gameplay', async () => {
    for (const style of ['classic', 'freeze'] as const) {
      const pictures: string[] = [];
      for (const progress of [0, 0.15, 0.5, 1]) {
        const picture = await failure({ style, progress, effectMs: 1500, ...FULL_HD });
        await save(`effect-${style}-${Math.round(progress * 100)}`, picture);
        pictures.push(picture);
      }
      // Each step changes the picture; the freeze effect is still once the stamp has landed.
      const moving = style === 'freeze' ? pictures.slice(0, 3) : pictures;
      expect(new Set(moving).size, style).toBe(moving.length);
      if (style === 'freeze') expect(pictures[3]).toBe(pictures[2]);
    }
    expect(pageErrors).toEqual([]);
  });
});
