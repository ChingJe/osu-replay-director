// End-to-end check that two playfield clips of one project draw with their own skins: the
// Skin row of the Inspector changes the picture of that clip in the preview and of no other clip,
// and an export of the same range draws the same pictures (bit for bit) as the preview.
import type { EditTimeline, PlayfieldClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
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

/** Where the play is cut: the first clip is the first two seconds of the range. */
const CUT_MS = 2000;
const SPAN_MS = 4000;

/** The playfield clips of a saved time line, in time order. */
function playClips(timeline: EditTimeline): PlayfieldClip[] {
  return timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is PlayfieldClip => clip.kind === 'playfield')
    .sort((a, b) => a.start - b.start);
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

describe('the skin of a playfield clip', () => {
  it('draws that clip with the skin the Inspector names, and no other clip', async () => {
    const refused = await page.evaluate(
      ([id, at]) => window.__ordTestEdit!({ op: 'split', clips: [id!], at: at!, alone: false }),
      [playClips(await savedTimeline(page))[0]!.id, from + CUT_MS] as const,
    );
    expect(refused).toBeNull();
    const [first, second] = playClips(await savedWhen(page, (t) => playClips(t).length === 2));
    expect([first!.look.skinId, second!.look.skinId]).toEqual(['builtin:clean', 'builtin:clean']);
    const inFirst = from + CUT_MS / 2;
    const inSecond = from + CUT_MS + CUT_MS / 2;
    const firstBefore = await previewHash(page, inFirst);
    const secondBefore = await previewHash(page, inSecond);

    await clickClip(page, second!.id);
    await waitForInspector(page, [second!.id]);
    await page.click('[data-select="clip-skin"] .select__btn');
    await page.click('[data-select="clip-skin"] [role="option"][data-value="builtin:flat"]');
    const after = playClips(
      await savedWhen(page, (t) => playClips(t)[1]!.look.skinId === 'builtin:flat'),
    );
    expect(after[0]!.look.skinId).toBe('builtin:clean');
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);

    // A selected clip is drawn on the monitor: clear the selection (a click on the black).
    const stage = (await page.locator('.playback-stage').boundingBox())!;
    await page.mouse.click(stage.x + 6, stage.y + 6);
    expect(await previewHash(page, inSecond)).not.toBe(secondBefore);
    expect(await previewHash(page, inFirst)).toBe(firstBefore);
  });
});

describeWithFfmpeg('the skins of two clips in an export', () => {
  it('are drawn as the preview draws them, bit for bit, in both clips', async () => {
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span: SPAN_MS,
      scenarios: [
        { name: 'first clip', at: CUT_MS / 2 },
        { name: 'second clip', at: CUT_MS + CUT_MS / 2 },
      ],
    });
    expect(unequal).toEqual([]);
    expect(identical).toBe(2);
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
