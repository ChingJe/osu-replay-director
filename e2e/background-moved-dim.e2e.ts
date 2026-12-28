// The Dim of a background that was moved or made small, in a vertical video, where the picture is
// far wider than the frame: all of the picture that shows is darkened, in the preview and in an
// export.
import type { BackgroundClip, EditTimeline, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { markAt, savedTimeline, savedWhen } from './timeline-parts.ts';

const WIDTH = 1080;
/** Past the cards that open the version. */
const INTO_PLAY_MS = 3000;
const DIM = 0.9;

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let background: BackgroundClip;
let at = 0;

const gameplayBackground = (timeline: EditTimeline): BackgroundClip =>
  timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is BackgroundClip => clip.kind === 'background')
    .sort((a, b) => b.duration - a.duration)[0]!;

async function edit(change: TimelineEdit): Promise<void> {
  expect(await page.evaluate((known) => window.__ordTestEdit!(known), change)).toBeNull();
}

async function place(position: [number, number], scale: number, dim: number): Promise<void> {
  const clip = background.id;
  await edit({ op: 'setProperty', clip, property: 'position', at: null, value: position });
  await edit({ op: 'setProperty', clip, property: 'scale', at: null, value: scale });
  await edit({ op: 'setClip', clip, patch: { dim }, alone: true });
  await savedWhen(page, (timeline) => {
    const saved = gameplayBackground(timeline);
    return (
      saved.dim === dim &&
      saved.transform.scale.value === scale &&
      saved.transform.position.value[0] === position[0]
    );
  });
}

/** The colours at the points of the picture, with the background darkened by `dim`. */
async function colours(
  points: readonly (readonly [number, number])[],
  position: [number, number],
  scale: number,
  dim: number,
): Promise<number[][]> {
  await place(position, scale, dim);
  const pixels = await previewPixels(page, at);
  return points.map(([x, y]) => [...pixels.subarray((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3)]);
}

/** Fails unless every point has the picture at full light without Dim and a tenth of it with. */
async function expectDarkened(
  points: readonly (readonly [number, number])[],
  position: [number, number],
  scale: number,
): Promise<void> {
  const bright = await colours(points, position, scale, 0);
  const dark = await colours(points, position, scale, DIM);
  points.forEach((point, index) => {
    const [full, dimmed] = [bright[index]!, dark[index]!];
    expect(full[1], `the picture is at ${point}`).toBeGreaterThan(100);
    for (const channel of [0, 1, 2]) {
      expect(Math.abs(dimmed[channel]! - full[channel]! * (1 - DIM)), `${point}`).toBeLessThan(3);
    }
  });
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  const vertical = '[data-studio="shape"] [data-shape="vertical"]';
  await page.click(vertical);
  await page.waitForSelector(`${vertical}[aria-pressed="true"]`, { timeout: 60_000 });
  await page.waitForSelector('[data-studio="shape"]:not([aria-busy])');
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  const timeline = await savedTimeline(page);
  background = gameplayBackground(timeline);
  at = background.start + INTO_PLAY_MS;
  const others = timeline.video
    .flatMap((track) => track.clips)
    .filter((clip) => clip.kind !== 'background')
    .map((clip) => clip.id);
  await edit({ op: 'setEnabled', clips: others, enabled: false, alone: true });
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('the Dim of a background that is not where the frame is', () => {
  it('darkens what a background moved aside brings into the frame', async () => {
    // Left of 600 is a part of the picture that lies outside the frame while it is not moved.
    await expectDarkened(
      [
        [100, 1400],
        [900, 1400],
      ],
      [600, 0],
      1,
    );
  }, 120_000);

  it('darkens all of a background made smaller than the frame', async () => {
    // At 30 % the frame's size is 378 to 702 across, and the picture 28 to 1052.
    await expectDarkened(
      [
        [200, 1100],
        [540, 1100],
        [880, 1100],
      ],
      [0, 0],
      0.3,
    );
    const [above] = await colours([[540, 200]], [0, 0], 0.3, DIM);
    expect(above).toEqual([0, 0, 0]);
  }, 120_000);

  it('exports the moved background as the preview shows it, bit for bit', async () => {
    await place([600, 0], 1, DIM);
    const from = onFrameGrid(at);
    const comparison = { span: 500, scenarios: [{ name: 'moved and darkened', at: 200 }] };
    // The Out point first: an In point that is not before the Out point there is, is refused.
    await markAt(page, from + comparison.span, 'KeyO');
    await markAt(page, from, 'KeyI');
    const { unequal } = await comparePreviewWithExport(page, from, comparison);
    expect(unequal).toEqual([]);
    expect(render.errors).toEqual([]);
  }, 600_000);
});
