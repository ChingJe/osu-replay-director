// End-to-end check of the studio's preview on a project of 22 minutes (a synthetic map played by
// Auto), with the export's motion blur on, so that a paused frame is drawn by a renderer of its
// own at the export's size: the page stays usable while the exact frame is worked out, the
// monitor says how far it is, a frame reached by going on from an earlier exact one is the same
// picture as one worked out from the start of the play, and it is the export's frame.
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { invoke, screenshotDir, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  FRAME_MS,
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewStatus,
  snapshot,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { sampleEvery } from './timing.ts';

/** The time of the map's last circle, ms: the play is about this long. */
const LAST_MS = 22 * 60_000;
/** What the page may take to answer an input while the exact frame is being worked out, ms. */
const RESPONSE_MS = 100;
/**
 * What each frame an exact draw goes through takes more than it needs, ms. Working out a frame
 * far into a long play takes seconds on a slow computer and a second or two on a fast one; the
 * checks below (the frame is still being worked out while the page is clicked, going on from an
 * exact frame is much quicker than starting over) must not depend on which, so the computer is
 * made to take at least this long for every frame: about 4 s for the frames up to 1,250 s into
 * the play, 60 ms for the 20 s that going on has to go through.
 */
const SLOW_FRAME_MS = 0.05;

let launched: LaunchedApp;
let page: Page;
let start = 0;

/** The user's settings: motion blur on, eight frames of it. */
async function blurOn(app: LaunchedApp): Promise<void> {
  await invoke(app.page, 'settings.writePortable', {
    settings: { export: { video: { motionBlur: { enabled: true, frames: 8, shutter: 1 } } } },
  });
  await app.page.reload();
  await app.page.waitForSelector('#beatmap-sets, #library', { timeout: 60_000 });
}

/** Moves the preview to the frame at `ms` and waits for it to be exact; how long that took, and its pixels. */
async function exactFrame(ms: number): Promise<{ took: number; hash: string }> {
  const index = Math.round(ms / FRAME_MS);
  const asked = Date.now();
  await page.evaluate((frame) => window.__ordTestPreview!.seekFrame(frame), index);
  const state = await waitForPreview(page, (now) => now.exact && now.frame === index);
  return { took: Date.now() - asked, hash: state.hash! };
}

/** Writes a measurement down where the run's report is made from (the console of a passing test is not shown). */
async function note(line: string): Promise<void> {
  const { appendFile, mkdir } = await import('node:fs/promises');
  const folder = process.env.ORD_E2E_SHOTS_DIR ?? screenshotDir;
  await mkdir(folder, { recursive: true });
  await appendFile(path.join(folder, 'preview-long-notes.txt'), `${line}\n`);
}

const progressText = (): Promise<string> =>
  page
    .locator('[data-studio="exact-progress"]')
    .evaluate((node) => ((node as HTMLElement).hidden ? '' : (node.textContent ?? '')));

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap(blurOn, LAST_MS));
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
  await page.evaluate((ms) => window.__ordTestPreview!.slowWarmUp(ms), SLOW_FRAME_MS);
  const timeline = (await savedProject(page)).project.timeline;
  start = playStart(timeline);
}, 900_000);

afterAll(async () => {
  await launched?.close();
});

describe('the preview of a long project, paused', () => {
  it('goes on from the exact frame it is at, and draws the frame a start from the play’s beginning draws', async () => {
    const far = onFrameGrid(start + 700_000);
    const middle = onFrameGrid(start + 600_000);
    const before = onFrameGrid(start + 580_000);
    await exactFrame(far);
    // Backward: worked out from the start of the play.
    await exactFrame(before);
    const continued = await exactFrame(middle);
    await exactFrame(far);
    const fromStart = await exactFrame(middle);
    await note(
      `exact frame at 10:00: ${continued.took} ms going on, ${fromStart.took} ms from the start`,
    );
    expect(continued.hash).toBe(fromStart.hash);
    expect(continued.took).toBeLessThan(fromStart.took / 2);
  }, 900_000);

  it('keeps the page responding while the exact frame is worked out, and says how far it is', async () => {
    // A move backward first, so that the next frame is worked out from the start of the play.
    await exactFrame(onFrameGrid(start + 1_000_000));
    await exactFrame(onFrameGrid(start + 100_000));
    // The readout goes with the work (at the next animation frame after the frame is exact).
    await until(progressText, (text) => text === '', { timeoutMs: 2000, intervalMs: 50 });
    await page.evaluate(() => {
      const w = window as unknown as { __input: number[] };
      w.__input = [];
      document.addEventListener(
        'pointerdown',
        (event) => w.__input.push(performance.now() - event.timeStamp),
        true,
      );
    });
    // Far into the play: worked out from its start with motion blur, it takes several seconds
    // (at least `SLOW_FRAME_MS` for each of its frames, whatever the computer).
    const target = Math.round(onFrameGrid(start + 1_250_000) / FRAME_MS);
    const asked = Date.now();
    await page.evaluate((frame) => window.__ordTestPreview!.seekFrame(frame), target);
    // Part of the way through the work: the readout is on, and a click is handled at once.
    const seen: string[] = [];
    for (let i = 0; i < 4000; i++) {
      const text = await progressText();
      if (text !== '') seen.push(`${Date.now() - asked} ms ${text}`);
      if (Number(/(\d+) %/.exec(text)?.[1] ?? -1) >= 25) break;
      if ((await previewStatus(page)).exact) break;
      await sampleEvery(25);
    }
    await note(
      `readout: ${seen.length} samples, ${seen.slice(0, 3).join(' | ')} ... ${seen.at(-1)}`,
    );
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]).toMatch(/Exact frame… \d+ %$/);
    await saveShot(page.locator('.studio-monhead'), 'pf-progress-text');
    // The clicks must land while the frame is still being worked out, or they prove nothing.
    const busyBefore = await previewStatus(page);
    expect(busyBefore.exact, 'the frame was already exact when the clicks began').toBe(false);
    for (let i = 0; i < 5; i++) {
      await page.click('[data-tab="media"]');
      await page.click('[data-tab="layouts"]');
    }
    const busyAfter = await previewStatus(page);
    await note(`still working after the clicks: progress ${busyAfter.exactProgress}`);
    expect(busyAfter.exact, 'the frame was exact before the clicks ended').toBe(false);
    expect(busyAfter.exactProgress, 'no exact frame was being worked out').not.toBeNull();
    const delays = await page.evaluate(() => (window as unknown as { __input: number[] }).__input);
    await note(
      `input delays during the exact frame (ms): ${delays.map((d) => d.toFixed(0)).join(' ')}`,
    );
    expect(delays.length).toBeGreaterThan(0);
    expect(Math.max(...delays)).toBeLessThan(RESPONSE_MS);
    const state = await waitForPreview(page, (now) => now.exact && now.frame === target);
    await note(`exact frame ready ${Date.now() - asked} ms after the move`);
    expect(state.exact).toBe(true);
    // The readout goes when the frame is on screen.
    await page.waitForFunction(
      () => document.querySelector<HTMLElement>('[data-studio="exact-progress"]')!.hidden,
    );
    expect(await progressText()).toBe('');
  }, 900_000);
});

describeWithFfmpeg('the exact frame of a long project', () => {
  it('is the frame the export draws', async () => {
    const from = onFrameGrid(start + 600_000);
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.inOut = { in: from, out: from + 2000 };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span: 2000,
      scenarios: [
        { name: 'long play start of range', at: 0 },
        { name: 'long play middle of range', at: 1000 },
      ],
    });
    expect(unequal).toEqual([]);
    expect(identical).toBe(2);
    expect((await snapshot(page)).exact).toBe(true);
  }, 900_000);
});
