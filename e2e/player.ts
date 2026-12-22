// The playback as the end-to-end tests see it: read through the test build's
// read-only hook (`window.__ordTest`) and moved by clicking the timeline.
import type { Page } from 'playwright';
import { stillBox, waitForStableLayout } from './layout.ts';
import { untilValue } from './timing.ts';

export type PlaybackSnapshot = NonNullable<
  ReturnType<NonNullable<Window['__ordTest']>['playback']>
>;

export function playbackSnapshot(page: Page): Promise<PlaybackSnapshot | null> {
  return page.evaluate(() => window.__ordTest?.playback() ?? null);
}

/** Waits until the playback's state satisfies `done`, polling the hook. */
export async function waitForPlayback(
  page: Page,
  done: (state: PlaybackSnapshot) => boolean,
  timeout = 60_000,
): Promise<PlaybackSnapshot> {
  const state = await untilValue(
    () => playbackSnapshot(page),
    (now) => now !== null && done(now),
    { timeoutMs: timeout, intervalMs: 100 },
  );
  return state!;
}

/** Pauses the playback, which a view opened from a paused studio already is: there, Space would start it. */
export async function pausePlayback(page: Page): Promise<PlaybackSnapshot> {
  if ((await playbackSnapshot(page))?.playing) await page.keyboard.press('Space');
  return waitForPlayback(page, (now) => !now.playing);
}

/** How far from the asked time the timeline may land (ms; a click lands on a pixel of the bar). */
const SEEK_TOLERANCE_MS = 60;

/**
 * Waits until the playback is paused at `time` and the HUD and the widgets show the values of
 * that time. The values are drawn by a later frame than the one that moved the clock, and the
 * playback is already paused before a click, so the pause alone says nothing about them.
 */
export function waitForSeek(page: Page, time: number): Promise<PlaybackSnapshot> {
  return waitForPlayback(
    page,
    (state) =>
      !state.playing &&
      Math.abs(state.time - time) < SEEK_TOLERANCE_MS &&
      state.hudTime !== null &&
      Math.abs(state.hudTime - time) < SEEK_TOLERANCE_MS,
  );
}

/** Moves the playhead to `time` by clicking the timeline (the playback is paused). */
export async function clickTimeline(
  page: Page,
  time: number,
  range: PlaybackSnapshot['range'],
): Promise<void> {
  const box = await stillBox(page.locator('[data-player="timeline"]'));
  const fraction = (time - range.start) / (range.end - range.start);
  await page.mouse.click(box.x + box.width * fraction, box.y + box.height / 2);
  await waitForSeek(page, time);
  // Let frames draw the new time.
  await waitForStableLayout(page, ['.playback-stage canvas']);
}
