// The play screen in a frame case: the studio's playback view draws the play itself (through the
// renderer of each skin the project uses, and the failure effect's own), not through the
// compositor the export and the preview draw with, so a case pauses it at fixed moments and
// hashes the picture. The same case recorded on the base commit and compared on a change shows a
// change to that drawing.
import { createHash } from 'node:crypto';
import { playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import type { ScreenShot, ScreenSpec } from './frame-baseline.ts';
import { giveSkinFrom, splitPlayAt } from './frame-skins.ts';
import { clickTimeline, playbackSnapshot, waitForPlayback } from './player.ts';
import { savedProject } from './saved.ts';
import { untilValue } from './timing.ts';

/** How long before the failure the play starts to run for the picture of the failure's end, ms. */
const FAILURE_LEAD_MS = 1000;

/** The picture of the play screen, as the PNG the page shows and its hash. */
export interface ScreenPicture {
  readonly shot: ScreenShot;
  readonly png: Buffer;
}

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

/** The failure effect clip of a time line; null for a play that did not fail. */
function failClipOf(timeline: EditTimeline) {
  return (
    timeline.video.flatMap((track) => track.clips).find((clip) => clip.kind === 'fail') ?? null
  );
}

/**
 * Cuts the open project's play in two and gives the part after the cut, and the failure effect,
 * the skins `spec` names. The studio must be showing the project.
 */
export async function prepareScreen(page: Page, spec: ScreenSpec): Promise<void> {
  if (spec.cutAtMs !== undefined) {
    const [first] = playfieldClipsOf((await savedProject(page)).project.timeline);
    if (first === undefined) throw new Error('The project has no playfield clip');
    const cut = first.start + spec.cutAtMs;
    await splitPlayAt(page, cut);
    if (spec.secondSkin !== undefined) await giveSkinFrom(page, cut, spec.secondSkin);
  }
  if (spec.failureStyle !== undefined) {
    const fail = failClipOf((await savedProject(page)).project.timeline);
    if (fail === null) throw new Error('The project has no failure effect to restyle');
    const refused = await page.evaluate((e) => window.__ordTestEdit!(e), {
      op: 'setClip',
      clip: fail.id,
      patch: { style: spec.failureStyle },
      alone: true,
    } as const);
    if (refused !== null) throw new Error(`The studio refused the failure style: ${refused}`);
  }
  if (spec.failSkin !== undefined) {
    const fail = failClipOf((await savedProject(page)).project.timeline);
    if (fail === null) throw new Error('The project has no failure effect to give a skin');
    await giveSkinFrom(page, fail.start, spec.failSkin);
  }
}

/** The picture the playback screen shows now, once two reads of it agree (a frame may be under way). */
async function stablePicture(page: Page): Promise<Buffer> {
  const read = (): Promise<Buffer> =>
    page.locator('.playback-stage canvas:visible').first().screenshot();
  let last = await read();
  const found = await untilValue(
    async () => {
      const now = await read();
      const same = now.equals(last);
      last = now;
      return same ? now : null;
    },
    (now) => now !== null,
    { timeoutMs: 30_000, intervalMs: 200 },
  );
  return found!;
}

/**
 * Shows the play screen (paused), pauses it at each moment `spec` names and returns the pictures,
 * then goes back to the studio. Moments are counted from the first playfield clip's start; the
 * play's own time at a moment is the clip's in point plus the offset, which holds at the speed
 * the play has in the project (the clips of a play cut in two carry on from each other).
 */
export async function screenPictures(page: Page, spec: ScreenSpec): Promise<ScreenPicture[]> {
  const timeline = (await savedProject(page)).project.timeline;
  const [first] = playfieldClipsOf(timeline);
  if (first === undefined) throw new Error('The project has no playfield clip');
  const moments = spec.at.map((ms) => ({ why: `at ${ms}`, offset: ms }));
  let failure: { offset: number } | null = null;
  if (spec.failureEnd === true) {
    const fail = failClipOf(timeline);
    if (fail === null) throw new Error('The project has no failure effect');
    failure = { offset: fail.start - first.start };
  }
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback:not([data-studio])');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 120_000 });
  if ((await playbackSnapshot(page))?.playing) await page.keyboard.press('Space');
  const state = await waitForPlayback(page, (now) => !now.playing);
  const pictures: ScreenPicture[] = [];
  /** Pauses the play screen at `offset` ms into the play (a click on the timeline). */
  const seek = async (why: string, offset: number): Promise<void> => {
    const time = first.inPoint + offset;
    try {
      await clickTimeline(page, time, state.range);
    } catch (error) {
      const range = JSON.stringify(state.range);
      throw new Error(
        `The play screen did not reach "${why}" (play time ${time} ms, range ${range})`,
        { cause: error },
      );
    }
  };
  try {
    for (const { why, offset } of moments) {
      await seek(why, offset);
      const png = await stablePicture(page);
      pictures.push({ shot: { why, hash: sha256(png) }, png });
    }
    if (failure !== null) {
      // A second before the failure, then play: the effect slows the play to a stop in real time
      // and stays where it ends, which is the picture taken (once it stops changing).
      await seek('before the failure', failure.offset - FAILURE_LEAD_MS);
      await page.keyboard.press('Space');
      await waitForPlayback(page, (now) => now.time >= first.inPoint + failure.offset - 1, 60_000);
      const png = await stablePicture(page);
      pictures.push({ shot: { why: 'failure end', hash: sha256(png) }, png });
    }
  } finally {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  }
  return pictures;
}
