// End-to-end check of a background that follows the cursor: the Inspector's Follow cursor changes
// the preview's picture of that clip while the field is still held, of no other clip, and an export
// of the same range draws the preview's pictures bit for bit.
import type { BackgroundClip, EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { allowPointerLock, fieldCentre } from './field-drag.ts';
import { waitForInspector } from './inspector.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewHash,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { clickClip } from './studio-elements.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let from = 0;

/** Where the background is cut: the first clip is the first two seconds of the range. */
const CUT_MS = 2000;
const SPAN_MS = 4000;
/** A moment in each part, past the half second in which the shift comes in. */
const IN_FIRST = CUT_MS / 2;
const IN_SECOND = CUT_MS + CUT_MS / 2;

/** The background clips of a saved time line that start at or after `start`, in time order. */
function backgrounds(timeline: EditTimeline, start: number): BackgroundClip[] {
  return timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is BackgroundClip => clip.kind === 'background' && clip.start >= start)
    .sort((a, b) => a.start - b.start);
}

/** The preview's picture at `ms` with nothing selected: a selected clip is drawn on the monitor. */
async function pictureAt(ms: number): Promise<string> {
  const stage = (await page.locator('.playback-stage').boundingBox())!;
  await page.mouse.click(stage.x + 6, stage.y + 6);
  return previewHash(page, ms);
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  from = onFrameGrid(playStart((await savedProject(page)).project.timeline));
  // The range of the export is marked in the project, so the studio is opened again on it.
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      project.inOut = { in: from, out: from + SPAN_MS };
    },
  );
  await page.setViewportSize({ width: 1920, height: 1080 });
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('a background that follows the cursor', () => {
  it('changes its picture while Follow cursor is dragged, and no other clip’s', async () => {
    const [whole] = backgrounds(await savedTimeline(page), from);
    const refused = await page.evaluate(
      ([id, at]) =>
        window.__ordTestEdit!({
          op: 'split',
          clips: [id as string],
          at: at as number,
          alone: true,
        }),
      [whole!.id, from + CUT_MS] as const,
    );
    expect(refused).toBeNull();
    const [, second] = backgrounds(
      await savedWhen(page, (t) => backgrounds(t, from).length >= 2),
      from,
    );
    const firstBefore = await pictureAt(from + IN_FIRST);
    const secondBefore = await pictureAt(from + IN_SECOND);

    await clickClip(page, second!.id);
    await waitForInspector(page, [second!.id]);
    const field = page.locator('[data-field="background-follow"]');
    expect(await field.inputValue()).toBe('0');
    const selectedBefore = await previewHash(page, from + IN_SECOND);
    await allowPointerLock(page, false);
    await field.scrollIntoViewIfNeeded();
    const { x, y } = await fieldCentre(field);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 100, y, { steps: 5 });
    // Held: the preview shows the value before it is set.
    expect(await previewHash(page, from + IN_SECOND)).not.toBe(selectedBefore);
    await page.mouse.up();
    const after = backgrounds(
      await savedWhen(page, (t) => (backgrounds(t, from)[1]!.follow ?? 0) > 0),
      from,
    );
    expect(after[0]!.follow).toBeUndefined();
    expect(after[1]!.follow).toBeCloseTo(Number(await field.inputValue()) / 100);

    expect(await pictureAt(from + IN_SECOND)).not.toBe(secondBefore);
    expect(await pictureAt(from + IN_FIRST)).toBe(firstBefore);
  });
});

describeWithFfmpeg('a followed background in an export', () => {
  it('is drawn as the preview draws it, bit for bit, in both clips', async () => {
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span: SPAN_MS,
      scenarios: [
        { name: 'still clip', at: IN_FIRST },
        { name: 'followed clip', at: IN_SECOND },
      ],
    });
    expect(unequal).toEqual([]);
    expect(identical).toBe(2);
    expect(render.errors).toEqual([]);
  }, 900_000);
});
