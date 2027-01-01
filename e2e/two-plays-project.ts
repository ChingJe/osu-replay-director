/** Opening a project of two plays in the studio, reading either half of its preview, and making its video. */
import { builtinLayoutPresetById, newProjectId, parseLibraryId } from '@ord/core';
import type { LookId } from '@ord/core';
import {
  DEFAULT_TIMELINE_RULES,
  buildTwoPlaysTimeline,
  firstLooksOf,
  timelineEnd,
} from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import {
  afterExportStart,
  drawnFrameHashes,
  exportEnd,
  hashDrawnFrames,
  mixedAudioHash,
  rememberQueuedJobs,
} from './export-run.ts';
import { invoke } from './launch.ts';
import { FRAME_MS, onFrameGrid, previewPixels, waitForPreview } from './preview-rig.ts';
import type { SavedProject } from './saved.ts';
import { untilValue } from './timing.ts';
import type { PairedPlay, Side } from './two-plays-rig.ts';

export const hashOf = ({ replayId }: Pick<PairedPlay, 'replayId'>): string =>
  parseLibraryId(replayId)!.id;

/** The last moment of the frame grid in the video of `timeline`, where its Out mark stands. */
export const lastOnGrid = (timeline: EditTimeline): number =>
  onFrameGrid(timelineEnd(timeline) - FRAME_MS);

/** The length of each card of `newVideoOfTwo`, ms. */
export const SHORT_CARDS = { opening: 1600, results: 2400 } as const;

/** The time line of a new video of the two `plays`, with its cards, which last a short while. */
export function newVideoOfTwo(
  [first, second]: readonly [PairedPlay, PairedPlay],
  players: readonly [string, string],
  { look = 'arc', shape = 'horizontal' }: { look?: LookId; shape?: 'horizontal' | 'vertical' } = {},
): EditTimeline {
  const { intro, outro, ...rules } = DEFAULT_TIMELINE_RULES;
  const preset = `builtin:${look}-of-two${shape === 'vertical' ? '-vertical' : ''}`;
  return buildTwoPlaysTimeline({
    rules: {
      ...rules,
      intro: { ...intro, beatmapCard: { enabled: true, duration: SHORT_CARDS.opening } },
      outro: { ...outro, results: { enabled: true, duration: SHORT_CARDS.results } },
    },
    facts: { first: first.facts, others: [{ play: 2, facts: second.facts }] },
    second: { kind: 'replay', hash: hashOf(second) },
    players,
    look,
    shape,
    cards: firstLooksOf(builtinLayoutPresetById(preset)!.parts.scenes),
  });
}

/**
 * Stores a project of the two `plays` with `timeline`, all else as in `base`, and opens it: always
 * in the studio. Gives its id, which is its name too.
 */
export async function openProjectOfTwo(
  page: Page,
  base: SavedProject,
  plays: readonly [PairedPlay, PairedPlay],
  timeline: EditTimeline,
  players: readonly [string, string] = ['Fake First', 'Fake Second'],
): Promise<string> {
  const id = newProjectId();
  await invoke(page, 'projects.save', {
    id,
    meta: {
      ...base.meta,
      name: id,
      plays: plays.map((play) => ({ kind: 'replay', hash: hashOf(play) })),
      players: [...players],
    },
    project: {
      ...base.project,
      timeline,
      inOut: { in: 0, out: lastOnGrid(timeline) },
    },
    create: true,
  });
  if (await page.isVisible('.playback')) await page.click('[data-tip^="Back to the"]');
  await page.click('.tabs [data-tab="projects"]');
  await page.click(`#project-list [data-project="${id}"] [data-action="open-project"]`);
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
  return id;
}

/** The pixels of either half of the picture at `ms`. */
export async function previewHalves(page: Page, ms: number): Promise<Record<Side, Buffer>> {
  const pixels = await previewPixels(page, ms);
  const { width, height } = await page.evaluate(() => window.__ordTestPreview!.status().size!);
  const half = (from: number): Buffer =>
    Buffer.concat(
      Array.from({ length: height }, (_, y) =>
        pixels.subarray((y * width + from) * 4, (y * width + from + width / 2) * 4),
      ),
    );
  return { left: half(0), right: half(width / 2) };
}

/** What was drawn and heard of a video. */
export interface MadeVideo {
  readonly frames: readonly string[];
  readonly sound: string;
}

/**
 * Opens the export dialog with Ctrl+E. An applied preset that brings other skins mounts the
 * playback again once they are looked up, and a press meant for the playback that is gone opens
 * nothing: as a user would, press again while no dialog is open.
 */
async function openExportDialog(page: Page): Promise<void> {
  const dialog = page.locator('dialog[data-dialog="export"][open]');
  try {
    await untilValue(
      async () => {
        if ((await dialog.count()) > 0) return true;
        await page.keyboard.press('Control+KeyE');
        return false;
      },
      (open) => open,
      { timeoutMs: 30_000, intervalMs: 500 },
    );
  } catch (error) {
    const toasts = await page.locator('.toast .msg').allTextContents();
    throw new Error(`The export dialog did not open; toasts: ${JSON.stringify(toasts)}`, {
      cause: error,
    });
  }
}

/** Exports the video of the project the studio has open, as the user does. */
export async function videoOfOpenProject(page: Page): Promise<MadeVideo> {
  await hashDrawnFrames(page);
  await page.evaluate(() => localStorage.setItem('ordTestKeepAudio', '1'));
  await rememberQueuedJobs(page);
  await openExportDialog(page);
  await page.click('[data-segmented="export-range"] [data-value="marks"]');
  await page.click('#export-start');
  await afterExportStart(page);
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
  const item = await exportEnd(page, queued.id);
  if (item.state !== 'done') throw new Error(`The export ended ${item.state}: ${item.error}`);
  return { frames: await drawnFrameHashes(page, item), sound: await mixedAudioHash(page, item) };
}
