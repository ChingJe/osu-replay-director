// End-to-end check that the preview plays into the results card of a long play as it does into
// the card of a short one: the frame renderer, the scene data and the views of the cards are
// there before the playhead gets to them, so the cut costs the frames that draw both sides and
// nothing of what is made for the first time. The same 10 s are played over the cut in a project
// of 22 minutes and in one of 40 seconds, with the export's motion blur on, and the longest stop
// of the page is compared (the software renderer of the run makes every frame slow; the long
// play must not be worse than the short one). A busy machine slows every frame, and the longest
// stop of a window is a single slow frame, so no figure of one run is held to a fixed number: the
// stop across the cut is read against the same play's own run-up to it (under the same load) and
// against the short play's, and the share of the time the page is stopped after the cut against
// the run-up's, which finds a card that costs something in every frame. A round that is over a
// limit is measured again, up to three rounds, since a busy machine can add the slow frame to one
// play and not to the next.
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
 * How much longer than the same play's run-up the stop across the cut may be: a ratio, and a
 * margin, ms. The run-up is read as the 75th percentile of its seconds' longest stops, so that
 * one slow frame there neither sets the limit nor hides a slow cut. The longest stop of a second
 * is one slow frame and varies a great deal with the load of the machine (about 100 ms to over
 * 2 s in the runs of this check), which is why the cut is held to the run-up of the same play,
 * under the same load, and not to a number; the short play's run-up is the second baseline, and
 * the long play is held to the larger.
 */
const RATIO = 1.5;
const MARGIN_MS = 100;
/** The length of a window of the run-up in which the longest stop of a second is read, ms. */
const SECOND_MS = 1000;
/** How many seconds of the run-up are read, ending {@link RUN_UP_END_MS} before the cut. */
const RUN_UP_SECONDS = 5;
const RUN_UP_END_MS = 2500;
/** The stop across the cut is read from this long before it to {@link ACROSS_END_MS} after it, ms. */
const ACROSS_START_MS = 2000;
const ACROSS_END_MS = 2500;
/**
 * The card after the cut, read for a cost every frame has: from this long after the cut until
 * {@link ACROSS_END_MS} after it (the cut itself is over), ms.
 */
const AFTER_START_MS = 300;
/**
 * How many times the share of the time the page is stopped in a frame may be after the cut as
 * before it, and a margin on that share. The share is dimensionless, so a slow or a busy machine
 * moves the run-up's and the card's alike.
 */
const SHARE_RATIO = 1.5;
const SHARE_MARGIN = 0.15;
/** A gap between two beats longer than the beat by this much counts as a stop of the page, ms. */
const STOP_MS = 20;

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
  /** The 75th percentile of the longest stops of the seconds of the run-up, ms. */
  readonly before: number;
  /** The longest stop of the page across the cut, ms. */
  readonly across: number;
  /** The share of the time the page was stopped in the run-up and after the cut, 0-1. */
  readonly shareBefore: number;
  readonly shareAfter: number;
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
    // Nothing is still on its way: no card waits for its data, the scene data and the views are
    // made (the preview does that a moment after the studio is shown), and play does not wait
    // for the loudness, so the run-up below is measured on a preview that has finished its set-up.
    await waitForPreview(
      page,
      (now) => now.ready && now.exact && !now.waiting && !now.loudnessWait && now.scenesPrepared,
      120_000,
    );
    const timeline = (await savedProject(page)).project.timeline;
    const cards = timeline.video.find((track) => track.id === 'cards')!;
    const cut = cards.clips.find(
      (clip) => clip.kind === 'scene' && clip.scene === 'results',
    )!.start;
    const from = onFrameGrid(cut - LEAD_MS);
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
    const share = (low: number, high: number): number => {
      const gaps = beats.filter((entry) => entry.at >= low && entry.at < high);
      const total = gaps.reduce((sum, entry) => sum + entry.gap, 0);
      const stopped = gaps.reduce((sum, entry) => sum + Math.max(0, entry.gap - STOP_MS), 0);
      return total === 0 ? 0 : stopped / total;
    };
    const runUpStart = cut - RUN_UP_END_MS - RUN_UP_SECONDS * SECOND_MS;
    const seconds = Array.from({ length: RUN_UP_SECONDS }, (_, index) =>
      worst(runUpStart + index * SECOND_MS, runUpStart + (index + 1) * SECOND_MS),
    ).sort((a, b) => a - b);
    return {
      before: seconds[Math.ceil(0.75 * RUN_UP_SECONDS) - 1]!,
      across: worst(cut - ACROSS_START_MS, cut + ACROSS_END_MS),
      shareBefore: share(runUpStart, cut - RUN_UP_END_MS),
      shareAfter: share(cut + AFTER_START_MS, cut + ACROSS_END_MS),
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

/**
 * How many times a short and a long play are measured, one after the other, before the cut of the
 * long play is held to have cost something. A busy machine can slow the one frame that decides
 * the stop across the cut, in one play and not in the next; a cut that really costs something
 * does so in every play (what is made for the first time is made again in each new app), so one
 * play within its limit is enough to show that the cut costs nothing.
 */
const MAX_ROUNDS = 3;
/** No new round is started once the test has run this long, so a stuck run ends in minutes, ms. */
const ROUNDS_DEADLINE_MS = 25 * 60_000;

describe('the cut into the results card', () => {
  it('costs a play of 22 minutes no more of the page than one of 40 seconds', async () => {
    const reports: string[] = [];
    const began = Date.now();
    let passed = false;
    for (
      let round = 1;
      round <= MAX_ROUNDS && !passed && (round === 1 || Date.now() - began < ROUNDS_DEADLINE_MS);
      round++
    ) {
      const short = await playOverTheCut(DEFAULT_MAP_MS);
      const long = await playOverTheCut(LONG_MS);
      const stopLimit = Math.max(short.before, long.before) * RATIO + MARGIN_MS;
      const shareLimit = long.shareBefore * SHARE_RATIO + SHARE_MARGIN;
      const describePlay = (name: string, cut: Cut): string =>
        `round ${round}, ${name}: run-up stop ${cut.before.toFixed(0)} ms, across the cut ${cut.across.toFixed(0)} ms (limit ${stopLimit.toFixed(0)} ms); stopped share before ${cut.shareBefore.toFixed(2)}, after ${cut.shareAfter.toFixed(2)} (limit ${shareLimit.toFixed(2)})`;
      reports.push(describePlay('40 s play', short), describePlay('22 min play', long));
      await note(reports.at(-2)!);
      await note(reports.at(-1)!);
      // A card that costs every frame something shows in how much of the time the page is stopped.
      passed = long.across <= stopLimit && long.shareAfter <= shareLimit;
    }
    expect(passed, reports.join('\n')).toBe(true);
  }, 2_400_000);
});
