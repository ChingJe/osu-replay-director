// A beatmap's storyboard in the vertical version of a replay, on a made-up set: a red square near
// the top of the storyboard's plane and a green one near its bottom.
import { rm } from 'node:fs/promises';
import type { EditTimeline, VideoClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { previewPixels } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { flushSaves, savedProject, savedProjectWhen } from './saved.ts';
import { saveShot } from './shots.ts';
import { selectClip } from './studio-elements.ts';

const OSB = [
  '[Events]',
  '//Storyboard Layer 2 (Foreground)',
  'Sprite,Foreground,Centre,"red.png",320,30',
  ' F,0,0,60000,1',
  'Sprite,Foreground,Centre,"green.png",320,450',
  ' F,0,0,60000,1',
  '',
].join('\n');

/** Past the beatmap card that opens a vertical version, ms of the video. */
const AT_MS = 4000;
/** The rows of a 1080 × 1920 picture each square is in, when the storyboard fills the frame. */
const TOP = [0, 400] as const;
const BOTTOM = [1520, 1920] as const;

let launched: LaunchedApp;
let page: Page;

const storyboardOf = (timeline: EditTimeline): VideoClip =>
  timeline.video.flatMap((track) => track.clips).find((clip) => clip.kind === 'storyboard')!;
const side = (shape: 'horizontal' | 'vertical') => `[data-studio="shape"] [data-shape="${shape}"]`;

async function choose(shape: 'horizontal' | 'vertical'): Promise<void> {
  await flushSaves(page);
  await page.click(side(shape));
  await page.waitForSelector(`${side(shape)}[aria-pressed="true"]`, { timeout: 60_000 });
  await page.waitForSelector('[data-studio="shape"]:not([aria-busy])');
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  await savedProjectWhen(page, ({ project }) => (project.timeline.shape ?? 'horizontal') === shape);
}

/** Turns the storyboard clip of the open version on or off with its switch. */
async function toggleStoryboard(): Promise<void> {
  const clip = storyboardOf((await savedProject(page)).project.timeline);
  await selectClip(page, clip.id);
  await page.click('[data-studio="inspector"] [data-switch="clip-enabled"]');
  await savedProjectWhen(
    page,
    ({ project }) => !storyboardOf(project.timeline).disabled !== !clip.disabled,
  );
}

/** How many pixels of the rows of the vertical picture are mostly of one colour. */
function count(pixels: Buffer, [from, to]: readonly [number, number], colour: 0 | 1): number {
  let found = 0;
  for (let at = from * 1080 * 4; at < to * 1080 * 4; at += 4) {
    const own = pixels[at + colour]!;
    if (own > 40 && [0, 1, 2].every((i) => i === colour || own > 3 * pixels[at + i]!)) found++;
  }
  return found;
}

const squares = (pixels: Buffer) => ({
  red: count(pixels, TOP, 0),
  green: count(pixels, BOTTOM, 1),
});
/** What the background alone counts to, from the version whose storyboard was turned off. */
let bare: ReturnType<typeof squares>;

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap(async () => {}, undefined, undefined, undefined, {
    files: [
      { name: 'Synthetic Artist - Preview Song (Test Mapper).osb', data: OSB },
      { name: 'red.png', data: solidPng(64, 64, [255, 0, 0, 255]) },
      { name: 'green.png', data: solidPng(64, 64, [0, 255, 0, 255]) },
    ],
  }));
  await openStudioWith(
    page,
    true,
    () => undefined,
    (project) => {
      // The colour counts need more light than a new project's Dim leaves.
      for (const clip of project.timeline.video.flatMap((track) => track.clips)) {
        if (clip.kind === 'background' || clip.kind === 'storyboard') clip.dim = 0.7;
      }
    },
  );
}, 240_000);

afterAll(async () => {
  await launched?.close();
  if (launched) await rm(launched.tempDir, { recursive: true, force: true });
});

describeWithFfmpeg('the storyboard of a vertical version', () => {
  it('fills the frame from top to bottom, as it is on in the horizontal version', async () => {
    await choose('vertical');
    expect(storyboardOf((await savedProject(page)).project.timeline).disabled).toBeFalsy();
    const on = await previewPixels(page, AT_MS);
    await saveShot(page, 'vertical-storyboard');
    await toggleStoryboard();
    const off = await previewPixels(page, AT_MS);
    expect(on.equals(off)).toBe(false);
    bare = squares(off);
    const shown = squares(on);
    // Each square is 256 pixels across here; the elements over it may cover a part.
    expect(shown.red - bare.red).toBeGreaterThan(10_000);
    expect(shown.green - bare.green).toBeGreaterThan(10_000);
  }, 300_000);

  it('is off when it is off in the horizontal version', async () => {
    const made = (await savedProject(page)).id!;
    await choose('horizontal');
    await toggleStoryboard();
    await invoke(page, 'projects.delete', { id: made });
    await choose('vertical');
    expect((await savedProject(page)).id).not.toBe(made);
    expect(storyboardOf((await savedProject(page)).project.timeline).disabled).toBe(true);
    expect(squares(await previewPixels(page, AT_MS))).toEqual(bare);
  }, 300_000);
});
