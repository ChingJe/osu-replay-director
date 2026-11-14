// End-to-end check that the preview plays into the results card of a long play as it does into
// the card of a short one: the frame renderer, the scene data and the views of the cards are
// there before the playhead gets to them, so the cut costs the frames that draw both sides and
// nothing of what is made for the first time. The same 10 s are played over the cut in a project
// of 22 minutes and in one of 40 seconds, with the export's motion blur on, and the longest stop
// of the page and the frames skipped are compared (the software renderer of the run makes every
// frame slow; the long play must not be worse than the short one). The frames skipped are read
// against each play's own run-up to the cut: a loaded run skips a large share of its frames
// everywhere, so only what the cut adds to a play says anything, and that is what is compared.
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
/** The most an exact frame of the long project may take in a software-rendered run, ms. */
const EXACT_WAIT = 900_000;
/** How long before the cut the play starts, ms. */
const LEAD_MS = 12_000;
/** How much slower than the short play's the cut may be: a ratio, and a margin, ms. */
// The longest stop across the cut is one slow frame, and under the software renderer of the run it
// varies from 250 to 500 ms between runs of the same code (both plays, whichever is run first), so
// the long play may be well above the short one before it is worse than it.
const RATIO = 2;
const MARGIN_MS = 100;
/**
 * How many more frames per second the cut may add to the long play than to the short one: the
 * count of a second varies by a few frames from one second of a loaded run to the next.
 */
const EXTRA_DROPPED = 10;
/** How long the windows are in which the frames skipped before and across the cut are counted, ms. */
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
  /** The longest stop of the page before the cut, and across it, ms. */
  readonly before: number;
  readonly across: number;
  /**
   * The most frames skipped in a second in a window before the cut and in one across it (of the
   * same length), and what the cut adds: how much more the second is than before it.
   */
  readonly droppedBefore: number;
  readonly droppedAcross: number;
  readonly droppedAdded: number;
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
    await waitForPreview(page, (now) => now.ready && now.exact, EXACT_WAIT);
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
    await waitForPreview(page, (now) => now.exact && now.frame === index, EXACT_WAIT);
    await beat(page);
    await page.evaluate(() => window.__ordTestPreview!.play());
    const dropped: { at: number; count: number }[] = [];
    await until(
      async () => {
        const state = await snapshot(page);
        dropped.push({ at: state.time, count: state.dropped });
        return state;
      },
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
    const most = (low: number, high: number): number =>
      Math.max(
        0,
        ...dropped
          .filter((entry) => entry.at >= low && entry.at < high)
          .map((entry) => entry.count),
      );
    const droppedBefore = most(cut - 2500 - WINDOW_MS, cut - 2500);
    const droppedAcross = most(cut - 2000, cut - 2000 + WINDOW_MS);
    return {
      before: worst(from + 1500, cut - 2500),
      across: worst(cut - 2000, cut + 2500),
      droppedBefore,
      droppedAcross,
      droppedAdded: droppedAcross - droppedBefore,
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
      `40 s play: longest stop before the cut ${short.before.toFixed(0)} ms, across it ${short.across.toFixed(0)} ms; frames skipped per second before ${short.droppedBefore}, across ${short.droppedAcross} (adds ${short.droppedAdded})`,
    );
    await note(
      `22 min play: longest stop before the cut ${long.before.toFixed(0)} ms, across it ${long.across.toFixed(0)} ms; frames skipped per second before ${long.droppedBefore}, across ${long.droppedAcross} (adds ${long.droppedAdded})`,
    );
    expect(long.across).toBeLessThanOrEqual(short.across * RATIO + MARGIN_MS);
    expect(long.droppedAdded).toBeLessThanOrEqual(short.droppedAdded + EXTRA_DROPPED);
  }, 1_800_000);
});
