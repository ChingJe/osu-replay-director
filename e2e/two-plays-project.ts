/** Opening a project of two plays in the studio, and reading either half of its preview. */
import { newProjectId, parseLibraryId } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { invoke } from './launch.ts';
import { FRAME_MS, onFrameGrid, previewPixels, waitForPreview } from './preview-rig.ts';
import type { SavedProject } from './saved.ts';
import type { PairedPlay, Side } from './two-plays-rig.ts';

export const hashOf = ({ replayId }: Pick<PairedPlay, 'replayId'>): string =>
  parseLibraryId(replayId)!.id;

/** The last moment of the frame grid in the video of `timeline`, where its Out mark stands. */
export const lastOnGrid = (timeline: EditTimeline): number =>
  onFrameGrid(timelineEnd(timeline) - FRAME_MS);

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
