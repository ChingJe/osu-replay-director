// End-to-end check that the preview plays into the results card of a long play as it does into
// the card of a short one: the frame renderer, the scene data and the views of the cards are
// there before the playhead gets to them, so the cut costs the frames that draw both sides and
// nothing of what is made for the first time. The same 10 s are played over the cut in a project
// of 22 minutes and in one of 40 seconds, with the export's motion blur on, and the longest stop
// of the page is compared (the software renderer of the run makes every frame slow; the long
// play must not be worse than the short one). A busy machine slows every frame, and the longest
// stop of a window is a single slow frame, so no figure of one run is held to a fixed number: the
// stop across the cut is read against the same play's own run-up to it (a window of the same
// length, under the same load) and against the short play's.
import path from 'node:path';
import type { Page } from 'playwright';
import { describe, expect, it } from 'vitest';
import { invoke, screenshotDir, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { FRAME_MS, onFrameGrid, snapshot, waitForPreview } from './preview-rig.ts';
import { DEFAULT_MAP_MS, launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';

/** The time of the long map's last circle, ms. */
const LONG_MS = 22 * 60_000;
/** How long before the cut the play starts, ms. */
const LEAD_MS = 12_000;
/**
 * How much longer than the plays' own run-up the stop across the cut may be: a ratio, and a
 * margin, ms. The longest stop of a window is one slow frame, and under the software renderer of
 * the run it varies from 150 to 500 ms between runs of the same code (and further on a busy
 * machine), so the cut is only held to what the same play's run-up has under the same load; the
 * short play's cut is a second baseline, the cut of the long one is held to the larger.
 */
const RATIO = 1.5;
const MARGIN_MS = 100;
/** How long the windows are in which the longest stops before and across the cut are read, ms. */
const WINDOW_MS = 4500;

/** The user's settings: motion blur on, eight frames of it. */
async function blurOn(app: LaunchedApp): Promise<void> {
  await invoke(app.page, 'settings.writePortable', {
    settings: { export: { video: { motionBlur: { enabled: true, frames: 8, shutter: 1 } } } },
  });
  await app.page.reload();
  await app.page.waitForSelector('#beatmap-sets, #library', { timeout: 60_000 });
}

/** Writes a measurement down where the run's report is made from. */
async function note(line: string): Promise<void> {
  const { appendFile, mkdir } = await import('node:fs/promises');
  const folder = process.env.ORD_E2E_SHOTS_DIR ?? screenshotDir;
  await mkdir(folder, { recursive: true });
  await appendFile(path.join(folder, 'preview-transition-notes.txt'), `${line}\n`);
}

/** What playing over the cut into the results card did to the page. */
interface Cut {
  /** The longest stop of the page in a window before the cut, and in one across it, ms. */
  readonly before: number;
  readonly across: number;
}

/** Opens a project whose play ends at `lastMs`, and plays the last seconds before its results card. */
async function playOverTheCut(lastMs: number): Promise<Cut> {
  const { launched, page } = await launchWithLongMap(blurOn, lastMs);
  try {
    await openStudioWith(
      page,
      true,
      () => undefined,
      () => {},
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const timeline = (await savedProject(page)).project.timeline;
    const cards = timeline.video.find((track) => track.id === 'cards')!;
    const cut = cards.clips.find(
      (clip) => clip.kind === 'scene' && clip.scene === 'results',
    )!.start;
    const from = onFrameGrid(cut - LEAD_MS);
    // Longer than the time before the data is asked for and the views are made.
    await page.waitForTimeout(8000);
    const index = Math.round(from / FRAME_MS);
    await page.evaluate((frame) => window.__ordTestPreview!.seekFrame(frame), index);
    await waitForPreview(page, (now) => now.exact && now.frame === index);
    await beat(page);
    await page.evaluate(() => window.__ordTestPreview!.play());
    await until(
      () => snapshot(page),
      (state) => !state.playing || state.time > cut + 3000,
      { timeoutMs: 300_000, intervalMs: 100 },
    );
    await page.evaluate(() => window.__ordTestPreview!.pause());
    const beats = await page.evaluate(
      () => (window as unknown as { __beats: { gap: number; at: number }[] }).__beats,
    );
    const worst = (low: number, high: number): number =>
      Math.max(
        0,
        ...beats.filter((entry) => entry.at >= low && entry.at < high).map((entry) => entry.gap),
      );
    return {
      before: worst(cut - 2500 - WINDOW_MS, cut - 2500),
      across: worst(cut - 2000, cut - 2000 + WINDOW_MS),
    };
  } finally {
    await launched.close();
  }
}

/** Starts recording how long the page is stopped, with where the preview is at the time. */
async function beat(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __beats: { gap: number; at: number }[] };
    w.__beats = [];
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      w.__beats.push({ gap: now - last, at: window.__ordTestPreview?.time() ?? 0 });
      last = now;
    }, 10);
  });
}

describe('the cut into the results card', () => {
  it('stops the page no longer in a play of 22 minutes than in one of 40 seconds', async () => {
    const short = await playOverTheCut(DEFAULT_MAP_MS);
    const long = await playOverTheCut(LONG_MS);
    await note(
      `40 s play: longest stop before the cut ${short.before.toFixed(0)} ms, across it ${short.across.toFixed(0)} ms`,
    );
    await note(
      `22 min play: longest stop before the cut ${long.before.toFixed(0)} ms, across it ${long.across.toFixed(0)} ms`,
    );
    const stopLimit = Math.max(short.across, long.before) * RATIO + MARGIN_MS;
    expect(long.across).toBeLessThanOrEqual(stopLimit);
  }, 1_800_000);
});
