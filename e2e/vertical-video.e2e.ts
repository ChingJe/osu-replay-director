// End-to-end check of a project whose time line says the video is vertical: the export is an
// upright video of the size of the settings, what is placed in the corners and the middle of its
// frame is drawn there, the monitor shows the very same frame, and opening a version of the other
// shape lays the player and the preview out again. Nothing in the interface makes such a project
// yet, so its file is written by hand.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { newProjectId } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { exportFramesDir, extractFrame, probe } from './export-run.ts';
import { invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  FRAME_MS,
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewPixels,
  rgba,
  tightRange,
  waitForPreview,
} from './preview-rig.ts';
import type { Comparison } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { addMediaElement } from './studio-elements.ts';
import { untilValue } from './timing.ts';

const WIDTH = 1080;
const HEIGHT = 1920;
const GREEN = [20, 220, 60] as const;

/** Where the picture is put, each in a size of its own: the four corners and the middle. */
const BOXES: readonly LayoutRect[] = [
  { x: 0, y: 0, width: 160, height: 160 },
  { x: 940, y: 0, width: 140, height: 140 },
  { x: 0, y: 1800, width: 120, height: 120 },
  { x: 980, y: 1820, width: 100, height: 100 },
  { x: 440, y: 860, width: 200, height: 200 },
];
/** How far inside and outside the edges of a box the colours are read, pixels. */
const MARGIN = 8;

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

/** Whether the pixel (`x`, `y`) of an upright frame is the picture's green (a video file changes it a little). */
function isGreen(pixels: Buffer, x: number, y: number): boolean {
  const at = (y * WIDTH + x) * 4;
  return GREEN.every((value, channel) => Math.abs(pixels[at + channel]! - value) <= 24);
}

/** Expects the picture to fill each of the boxes and to end at their edges. */
function expectBoxes(pixels: Buffer, where: string): void {
  expect(pixels.length, `${where}: the frame is 1080×1920 RGBA`).toBe(WIDTH * HEIGHT * 4);
  for (const { x, y, width, height } of BOXES) {
    const right = x + width;
    const bottom = y + height;
    for (const px of [x + MARGIN, right - MARGIN])
      for (const py of [y + MARGIN, bottom - MARGIN])
        expect(isGreen(pixels, px, py), `${where}: inside at (${px}, ${py})`).toBe(true);
    const middle = { x: x + width / 2, y: y + height / 2 };
    for (const [px, py] of [
      [x - MARGIN, middle.y],
      [right + MARGIN, middle.y],
      [middle.x, y - MARGIN],
      [middle.x, bottom + MARGIN],
    ] as const) {
      if (px < 0 || px >= WIDTH || py < 0 || py >= HEIGHT) continue;
      expect(isGreen(pixels, px, py), `${where}: outside at (${px}, ${py})`).toBe(false);
    }
  }
}

/** The sizes of the canvases `selector` finds, in their own pixels. */
const canvasSizes = (selector: string): Promise<[number, number][]> =>
  page.$$eval(selector, (canvases) =>
    (canvases as HTMLCanvasElement[]).map((canvas) => [canvas.width, canvas.height]),
  );

/** Waits until the player's own picture is on show in the proportions `width` : `height`. */
async function waitForPlayerShape(width: number, height: number): Promise<void> {
  await untilValue(
    () => canvasSizes('.playback .game-canvas'),
    // The picture is fitted to the window in whole pixels.
    (sizes) => sizes.length > 0 && sizes.every(([w, h]) => Math.abs(w / h - width / height) < 0.01),
    { timeoutMs: 60_000 },
  );
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('a vertical project', () => {
  it('is exported upright, everything where its frame says, as the monitor shows it', async () => {
    const file = path.join(launched.tempDir, 'green.png');
    await writeFile(file, solidPng(64, 64, [...GREEN, 255]));
    const id = await addMediaElement(launched, file);
    const from = onFrameGrid(playStart((await savedProject(page)).project.timeline) + 1000);
    const comparison: Comparison = {
      span: 2000,
      scenarios: [{ name: 'vertical frame', at: 1000 }],
    };
    const tight = tightRange(from, comparison);
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        const { timeline } = project;
        timeline.shape = 'vertical';
        const index = timeline.video.findIndex((track) => track.clips.some((c) => c.id === id));
        const [track] = timeline.video.splice(index, 1);
        for (const [n, box] of BOXES.entries()) {
          const copy = structuredClone(track!);
          copy.id = `green-${n}`;
          copy.clips = copy.clips.filter((clip) => clip.id === id);
          for (const clip of copy.clips) {
            clip.id = `green-clip-${n}`;
            if (clip.kind === 'element') clip.transform.rect = { ...box };
          }
          timeline.video.push(copy);
        }
        project.inOut = { in: tight.start, out: tight.start + tight.comparison.span };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    // The project was read as it was written, not made again.
    const kept = (await savedProject(page)).project.timeline;
    expect(kept.shape).toBe('vertical');
    expect(kept.video.filter((track) => track.id.startsWith('green-'))).toHaveLength(BOXES.length);

    expectBoxes(await previewPixels(page, from + 1000), 'monitor');
    const { unequal, job } = await comparePreviewWithExport(page, tight.start, tight.comparison);
    expect(unequal).toEqual([]);
    expect(render.errors).toEqual([]);
    expect(job.video).toMatchObject({ width: WIDTH, height: HEIGHT });

    const { fileName } = (await invoke(page, 'export.queue', {})).items.at(-1)!;
    const written = (await readdir(launched.tempDir, { recursive: true })).find(
      (name) => path.basename(name) === fileName,
    );
    const video = path.join(launched.tempDir, written!);
    expect(probe(video).video).toMatchObject({ width: WIDTH, height: HEIGHT });
    const frames = exportFramesDir('vertical');
    await mkdir(frames, { recursive: true });
    const png = path.join(frames, 'vertical.png');
    // ffmpeg gives the first frame at or after the moment it is asked for: a little before the frame's own is that frame.
    extractFrame(video, (tight.comparison.scenarios[0]!.at - 0.4 * FRAME_MS) / 1000, png);
    expectBoxes(rgba(await readFile(png)), 'export');
  }, 900_000);

  it('gives way to a horizontal version of the play, and comes back', async () => {
    const upright = await savedProject(page);
    const wideId = newProjectId();
    const { shape: _shape, ...timeline } = upright.project.timeline;
    await invoke(page, 'projects.save', {
      id: wideId,
      meta: { ...upright.meta, name: 'Wide' },
      project: { ...upright.project, timeline },
      create: true,
    });
    const switchTo = async (version: string, width: number, height: number): Promise<void> => {
      await page.click('[data-studio="project-name"]');
      await page.click(`.version-menu [data-version="${version}"]`);
      await page.waitForFunction((wanted) => window.__ordTestProject?.()?.id === wanted, version);
      await waitForPlayerShape(width, height);
      await untilValue(
        () => canvasSizes('.playback-stage .preview-canvas'),
        (sizes) => sizes.length > 0 && sizes.every(([w, h]) => w === width && h === height),
        { timeoutMs: 60_000 },
      );
    };
    await waitForPlayerShape(WIDTH, HEIGHT);
    await switchTo(wideId, 1920, 1080);
    await switchTo(upright.id!, WIDTH, HEIGHT);
  }, 300_000);
});
