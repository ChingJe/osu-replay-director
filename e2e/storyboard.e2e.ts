// End-to-end check of a beatmap's storyboard as a clip, on a made-up set whose `.osb` has a red
// square in the wide margin left of the 4:3 area (visible 8 s to 16 s of the beatmap) and a
// turning green square above the play:
// - a new project has the clip on its own track, above the Background and under the Playfield,
//   with the Dim of the new-project background;
// - the preview draws the sprite in the 16:9 part and leaves it out of the 4:3 part;
// - every compared frame of the preview is bit for bit the export's;
// - two clips keep their own Dim: changing one in the Inspector leaves the other as it was, in the
//   project and in the picture.
// Screenshots go to test-results/e2e.
import type { EditTimeline, StoryboardClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { flushSaves, savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { selectClip } from './studio-elements.ts';

const OSB = [
  '[Events]',
  '//Storyboard Layer 2 (Foreground)',
  'Sprite,Foreground,Centre,"red.png",-60,240',
  ' F,0,8000,8500,0,1',
  ' F,0,16000,16500,1,0',
  '//Storyboard Layer 1 (Pass)',
  'Sprite,Pass,Centre,"green.png",320,40',
  ' F,0,3000,3000,1',
  ' P,0,3000,40000,A',
  ' R,0,3000,40000,0,12',
  '',
].join('\n');

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

const clipsOf = (timeline: EditTimeline): StoryboardClip[] =>
  timeline.video.flatMap((track) =>
    track.clips.filter((clip): clip is StoryboardClip => clip.kind === 'storyboard'),
  );

/** The video time at which the clip shows beatmap time `ms`. */
const videoTimeOf = (clip: StoryboardClip, ms: number): number => clip.start + ms - clip.inPoint;

/** The colour of a pixel of a picture of `height` rows. */
function pixel(pixels: Buffer, x: number, y: number, height = 1080): [number, number, number] {
  const width = pixels.length / 4 / height;
  const at = (y * width + x) * 4;
  return [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
}

/** Where the centre of the red square is in a 1920 x 1080 frame: x = -60 of the plane, at 2.25 pixels a unit. */
const RED = { x: 240 + Math.round(-60 * 2.25), y: 540 };

/** Where the centre of the turning green square is: (320, 40) of the plane, in the 4:3 area or the 16:9 frame alike. */
const GREEN = { x: 240 + Math.round(320 * 2.25), y: Math.round(40 * 2.25) };

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap(
    async () => {},
    undefined,
    undefined,
    undefined,
    {
      files: [
        { name: 'Synthetic Artist - Preview Song (Test Mapper).osb', data: OSB },
        { name: 'red.png', data: solidPng(64, 64, [255, 0, 0, 255]) },
        { name: 'green.png', data: solidPng(64, 64, [0, 255, 0, 255]) },
      ],
      general: { EpilepsyWarning: 1 },
    },
  ));
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

/** Opens the studio again on the project changed by `change`, with the marks at `from` and `from + span`. */
async function reopen(
  change: (timeline: EditTimeline) => void,
  marks?: { from: number; span: number },
): Promise<void> {
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      change(project.timeline);
      if (marks !== undefined) project.inOut = { in: marks.from, out: marks.from + marks.span };
    },
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

describeWithFfmpeg('the beatmap storyboard clip', () => {
  it('is in a new project on its own track above the background and under the playfield', async () => {
    await flushSaves(page);
    const { timeline } = (await savedProject(page)).project;
    const names = timeline.video.map((track) => track.name);
    const own = timeline.video.findIndex((track) =>
      track.clips.some((c) => c.kind === 'storyboard'),
    );
    expect(own).toBeGreaterThan(names.indexOf('Background'));
    expect(own).toBeLessThan(names.indexOf('Playfield'));
    const [clip] = clipsOf(timeline);
    expect(clip).toMatchObject({ dim: 0.7, frame: 'beatmap' });
  }, 120_000);

  it('shows the Length, Dim and Frame rows and the flashing lights line', async () => {
    const [clip] = clipsOf((await savedProject(page)).project.timeline);
    await selectClip(page, clip!.id);
    for (const row of ['length', 'dim', 'storyboardFrame']) {
      expect(await page.locator(`[data-studio="inspector"] [data-prop="${row}"]`).count()).toBe(1);
    }
    expect(await page.locator('[data-storyboard-flashes]').textContent()).toBe(
      'This storyboard has flashing lights.',
    );
  });

  it('draws the sprite in the 16:9 part and leaves it out of the 4:3 part', async () => {
    const [clip] = clipsOf((await savedProject(page)).project.timeline);
    await reopen((timeline) => {
      clipsOf(timeline)[0]!.frame = '16:9';
    });
    const before = await previewPixels(page, videoTimeOf(clip!, 6000));
    const during = await previewPixels(page, videoTimeOf(clip!, 12_000));
    const [r, g, b] = pixel(during, RED.x, RED.y);
    expect(r, `red square: ${[r, g, b]}`).toBeGreaterThanOrEqual(60);
    expect(g).toBeLessThan(30);
    expect(b).toBeLessThan(30);
    expect(pixel(before, RED.x, RED.y)[0]).toBeLessThan(60);
    await saveShot(page, 'storyboard-wide', { stable: ['.playback-stage canvas'] });
    await reopen((timeline) => {
      clipsOf(timeline)[0]!.frame = '4:3';
    });
    const narrow = await previewPixels(page, videoTimeOf(clip!, 12_000));
    expect(pixel(narrow, RED.x, RED.y)[0]).toBeLessThan(60);
  }, 300_000);

  it('draws every compared frame of the preview as the export does, bit for bit', async () => {
    const [clip] = clipsOf((await savedProject(page)).project.timeline);
    const from = onFrameGrid(videoTimeOf(clip!, 6000));
    await reopen(
      (timeline) => {
        clipsOf(timeline)[0]!.frame = '16:9';
      },
      { from, span: 12_000 },
    );
    const comparison = {
      span: 12_000,
      scenarios: [
        { name: 'before the red square', at: 500 },
        { name: 'red square fading in', at: 2250 },
        { name: 'red square', at: 4000 },
        { name: 'turning square', at: 7300 },
        { name: 'red square gone', at: 10_700 },
      ],
    };
    const { unequal } = await comparePreviewWithExport(page, from, comparison);
    expect(unequal).toEqual([]);
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('gives every clip its own Dim', async () => {
    await reopen((timeline) => {
      const track = timeline.video.find((t) => t.clips.some((c) => c.kind === 'storyboard'))!;
      const first = track.clips[0] as StoryboardClip;
      const half = first.duration / 2;
      const second: StoryboardClip = {
        ...first,
        id: 'storyboard-second',
        start: first.start + half,
      };
      first.duration = half;
      second.duration = half;
      // Both show the same part of the storyboard, so only their Dim tells their pictures apart.
      second.inPoint = first.inPoint;
      track.clips.push(second);
    });
    const [first, second] = clipsOf((await savedProject(page)).project.timeline);
    await selectClip(page, first!.id);
    const field = page.locator('[data-studio="inspector"] [data-prop="dim"] input');
    await field.fill('20');
    await field.press('Enter');
    await flushSaves(page);
    const after = clipsOf((await savedProject(page)).project.timeline);
    expect(after.find((c) => c.id === first!.id)!.dim).toBeCloseTo(0.2);
    expect(after.find((c) => c.id === second!.id)!.dim).toBeCloseTo(0.7);
    expect(after.find((c) => c.id === second!.id)!.frame).toBe(second!.frame);
    // The turning green square at the same storyboard time in each clip: bright under 20 % Dim,
    // dark under 70 %.
    const at = Math.max(3500, first!.inPoint + 1000);
    expect(at - first!.inPoint).toBeLessThan(first!.duration);
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const lighter = pixel(await previewPixels(page, videoTimeOf(first!, at)), GREEN.x, GREEN.y);
    const darker = pixel(await previewPixels(page, videoTimeOf(second!, at)), GREEN.x, GREEN.y);
    expect(lighter[1], `20 %: ${lighter}, 70 %: ${darker}`).toBeGreaterThan(darker[1] + 60);
    expect(lighter[1]).toBeGreaterThan(150);
  }, 300_000);
});
