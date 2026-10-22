// The playback as the end-to-end tests see it: read through the test build's
// read-only hook (`window.__ordTest`) and moved by clicking the timeline.
import type { Page } from 'playwright';
import { waitForStableLayout } from './layout.ts';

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
  const deadline = Date.now() + timeout;
  for (;;) {
    const state = await playbackSnapshot(page);
    if (state && done(state)) return state;
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for the playback: ${JSON.stringify(state)}`);
    }
    await page.waitForTimeout(100);
  }
}

/** Moves the playhead to `time` by clicking the timeline (the playback is paused). */
export async function clickTimeline(
  page: Page,
  time: number,
  range: PlaybackSnapshot['range'],
): Promise<void> {
  const box = await page.locator('[data-player="timeline"]').boundingBox();
  if (!box) throw new Error('The timeline is not visible.');
  const fraction = (time - range.start) / (range.end - range.start);
  await page.mouse.click(box.x + box.width * fraction, box.y + box.height / 2);
  await waitForPlayback(page, (state) => !state.playing && Math.abs(state.time - time) < 60);
  // Let frames draw the new time.
  await waitForStableLayout(page, ['.playback-stage canvas']);
}
