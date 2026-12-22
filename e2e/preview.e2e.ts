// End-to-end check of the studio's preview: it draws the video's frames as the export does
// (the same pixels), plays them on the sound's clock, loops, and keeps a bounded number of
// playbacks. A synthetic map of about 40 s with a break is played by Auto.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import {
  FRAME_MS,
  SCENARIOS,
  SPAN,
  comparePreviewWithExport,
  exactAfterMs,
  playStart,
  previewHash,
  scenarioTimeline,
  snapshot,
  waitForPreview,
  waitForPreviewPixels,
} from './preview-rig.ts';
import type { Snapshot } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { SAVES_SHOTS, saveShot } from './shots.ts';
import { letTimePass, sampleEvery } from './timing.ts';

let launched: LaunchedApp;
let page: Page;

let render: { log: string[]; errors: string[] };
let start = 0;

/** The window the preview plays in while its clock is watched. */
const PLAYING_WINDOW = { width: 1280, height: 720 };
/** How long the preview's clock is watched against real time. */
const CLOCK_WATCH_MS = 1500;
/** The gap between two looks at the picture while frames are skipped. */
const SAMPLE_MS = 150;
/** The gap between two looks at the clock while it loops. */
const LOOP_SAMPLE_MS = 40;

/** The preview's state, and the page's own clock (ms) at the same moment. */
interface Timed {
  state: Snapshot;
  wall: number;
}
const timed = (): Promise<Timed> =>
  page.evaluate(() => ({ state: window.__ordTestPreview!.snapshot(), wall: performance.now() }));

/**
 * The video time ran with the page's real time between `from` and `to`. Both are read inside the
 * page, so a slow round trip on a busy machine stretches both sides alike; the picture shown is
 * the last frame drawn, which can be a slow frame behind.
 */
function expectRealTime(from: Timed, to: Timed): void {
  const wall = to.wall - from.wall;
  const video = to.state.time - from.state.time;
  expect(video).toBeGreaterThan(wall * 0.8);
  expect(video).toBeLessThan(wall * 1.2 + 100);
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  // The project the play now has is changed to the scenarios, and the play opened again.
  await openStudioWith(
    page,
    true,
    (saved) => {
      const timeline = scenarioTimeline(saved.project.timeline);
      start = playStart(timeline);
      return timeline;
    },
    (project, timeline) => {
      project.timeline = timeline;
      project.inOut = { in: start, out: start + SPAN };
    },
  );
});

afterAll(async () => {
  await launched?.close();
});

describe('the studio’s preview', () => {
  /** The frame at video ms `ms`, shown exactly. */
  const showFrame = async (ms: number): Promise<void> => {
    await previewHash(page, ms);
  };

  it('is made when the studio opens and shows the video on the monitor', async () => {
    const state = await waitForPreview(page, (now) => now.ready);
    expect(state.size).toEqual({ width: 1920, height: 1080 });
    await waitForPreview(page, (now) => now.exact);
    await waitForStableLayout(page, ['.preview-canvas', '[data-studio="timeline"]']);
    await saveShot(page, 'preview-open');
    expect(await page.isVisible('.preview-canvas')).toBe(true);
  });

  it('draws each frame as the export does: the same pixels', async () => {
    exactAfterMs.length = 0;
    const { unequal, identical } = await comparePreviewWithExport(page, start);
    expect(unequal).toEqual([]);
    console.info(`${identical} of ${SCENARIOS.length} frames are bit for bit the export's`);
    console.info(`Exactly shown after (ms): ${exactAfterMs.join(' ')}`);
    expect(render.errors).toEqual([]);
  });

  it.runIf(SAVES_SHOTS)(
    'is photographed at the two window sizes at a cut and with a play in a corner',
    async () => {
      for (const [width, height] of [
        [1920, 1080],
        [1280, 720],
      ] as const) {
        await page.setViewportSize({ width, height });
        await showFrame(start + 3000);
        await waitForStableLayout(page, ['.preview-canvas', '[data-studio="timeline"]']);
        await saveShot(page, `preview-${width}-first-cut`);
        await showFrame(start + 4500);
        await waitForStableLayout(page, ['.preview-canvas', '[data-studio="timeline"]']);
        await saveShot(page, `preview-${width}-play-in-a-group`);
      }
    },
  );

  it('plays on the sound’s clock, and skips frames instead of slowing down when the computer is behind', async () => {
    await page.setViewportSize(PLAYING_WINDOW);
    await showFrame(start + 1000);
    await page.evaluate(() => window.__ordTestPreview!.play());
    await waitForPreview(page, (now) => now.playing && now.audio.ms !== null);
    const before = await timed();
    await letTimePass(CLOCK_WATCH_MS);
    const quick = await timed();
    // The clock ran with real time, however many frames could be drawn.
    expectRealTime(before, quick);
    expect(quick.state.audio.starved).toBe(false);
    // A computer that takes 150 ms for a frame: the clock still runs in real time, frames are skipped.
    await page.evaluate(() => window.__ordTestPreview!.slowDraw(150));
    const slowFrom = await timed();
    await letTimePass(CLOCK_WATCH_MS);
    const slow = await timed();
    expectRealTime(slowFrom, slow);
    expect(slow.state.dropped).toBeGreaterThan(0);
    expect(slow.state.audio.starved).toBe(false);
    // The picture goes on being drawn while it skips: it is not black.
    for (let i = 0; i < 5; i++) {
      const shown = await snapshot(page);
      expect(
        shown.lit,
        `the share of the picture that is lit (${JSON.stringify(shown)})`,
      ).toBeGreaterThan(0);
      await sampleEvery(SAMPLE_MS);
    }
    await page.waitForSelector('[data-studio="dropped"]:not([hidden])');
    expect(await page.textContent('[data-studio="dropped"]')).toMatch(/Skipping \d+ frames\/s/);
    await saveShot(page, 'preview-dropping-frames');
    await page.evaluate(() => window.__ordTestPreview!.slowDraw(0));
    await page.evaluate(() => window.__ordTestPreview!.pause());
    await waitForPreview(page, (now) => !now.playing);
  });

  it('loops between In and Out, the sound going on without running out', async () => {
    await page.setViewportSize(PLAYING_WINDOW);
    // In and Out on the frame grid: 2 s of the first part.
    for (const [ms, key] of [
      [start + 500, 'KeyI'],
      [start + 2500, 'KeyO'],
    ] as const) {
      await showFrame(ms);
      await page.keyboard.press(key);
    }
    await page.click('[data-studio="loop"]');
    await page.waitForSelector('[data-studio="loop-range"]:not([hidden])');
    await showFrame(start + 1500);
    await page.evaluate(() => window.__ordTestPreview!.play());
    await waitForPreview(page, (now) => now.playing && now.audio.ms !== null);
    const seen: Snapshot[] = [];
    const until = performance.now() + 7000;
    while (performance.now() < until) {
      seen.push(await snapshot(page));
      await sampleEvery(LOOP_SAMPLE_MS);
    }
    await page.evaluate(() => window.__ordTestPreview!.pause());
    const turns = seen.filter((now, i) => i > 0 && now.time < seen[i - 1]!.time - 500).length;
    // 7 s of a loop 2 s long, starting 1 s from its end: at least two turns.
    expect(turns).toBeGreaterThanOrEqual(2);
    const times = seen.map((now) => Math.round(now.time - start));
    for (const now of seen) {
      expect(now.time, times.join(' ')).toBeGreaterThan(start + 500 - 150);
      expect(now.time, times.join(' ')).toBeLessThan(start + 2500 + 150);
    }
    expect(seen.every((now) => !now.audio.starved)).toBe(true);
    await saveShot(page, 'preview-loop');
    await page.click('[data-studio="loop"]');
  });

  it('holds a bounded number of playbacks however the playhead is moved', async () => {
    await page.setViewportSize(PLAYING_WINDOW);
    const frames = Math.round(SPAN / FRAME_MS);
    const first = Math.round(start / FRAME_MS);
    let seed = 7;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed;
    };
    const counts: number[] = [];
    for (let i = 0; i < 40; i++) {
      const frame = first + (next() % frames);
      await page.evaluate((index) => window.__ordTestPreview!.seekFrame(index), frame);
      await waitForPreview(page, (now) => now.frame === frame && !now.playing);
      counts.push((await snapshot(page)).sessions);
    }
    // Three plays at most are drawn at once here: the shots of a frame and of the one before it, and
    // the HUD's own (`numbers`), are all that are made; the count settles.
    expect(Math.max(...counts)).toBeLessThanOrEqual(8);
    expect(counts.at(-1)).toBe(counts[19]);
  });

  it('is made again, with a message, after the graphics driver is lost', async () => {
    await page.setViewportSize(PLAYING_WINDOW);
    await showFrame(start + 1000);
    const before = await snapshot(page);
    await page.evaluate(() => window.__ordTestPreview!.loseContext());
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.toast')].some((toast) =>
        toast.textContent?.includes('lost the graphics driver'),
      ),
    );
    // A new picture is made, and shows the same frame once it is drawn.
    const again = await waitForPreviewPixels(page, (now) => now.ready && now.exact && now.lit! > 0);
    expect(again.size).toEqual(before.size);
    expect(await page.isVisible('.preview-canvas')).toBe(true);
  });
});
