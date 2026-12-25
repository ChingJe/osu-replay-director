// End-to-end check of a project whose time line says the video is vertical: the export is an
// upright video of the size of the settings, what is placed in the corners and the middle of its
// frame is drawn there, the monitor shows the very same frame, the export dialog and the safe areas
// are those of its shape, and opening a version of the other shape lays the player and the preview
// out again. Nothing in the interface makes such a project yet, so its file is written by hand.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { newProjectId } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { cardClipsOf, elementClipsOf, playfieldClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { exportFramesDir, extractFrame, probe } from './export-run.ts';
import { invoke, screenshotDir } from './launch.ts';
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

/** What the header over the monitor can say, as the studio would tell it. */
const SAYINGS = {
  'lower resolution': { playing: true },
  'skipped frames': { dropped: 120 },
  'exact frame': { exactProgress: 0.99 },
  'loudness wait': { loudnessWait: { progress: 0.99 } },
  'website data': {
    website: { kind: 'old', text: 'WEBSITE DATA OF 20 DEC 2025', tip: 'Made-up data' },
  },
  solo: { solo: true },
  // Said by the frame at the playhead itself.
  'two replays': {},
} as const;
type Saying = keyof typeof SAYINGS;

/** Makes the header say `sayings` with a loop on, and waits until it does. */
async function sayInHeader(sayings: readonly Saying[]): Promise<void> {
  const marks = {
    looping: true,
    playing: false,
    dropped: 0,
    exactProgress: null,
    loudnessWait: null,
    website: null,
    solo: false,
    ...(sayings.includes('two replays') ? {} : { plan: null }),
    ...Object.assign({}, ...sayings.map((saying) => SAYINGS[saying])),
  };
  await page.evaluate((shown) => {
    window.__ordTestMonitorMarks = shown;
  }, marks);
  const shownBy: Readonly<Record<Saying, string>> = {
    'lower resolution': '[data-studio="zoom-hint"]',
    'skipped frames': '[data-studio="dropped"]',
    'exact frame': '[data-studio="exact-progress"]',
    'loudness wait': '[data-studio="loudness-wait"]',
    'website data': '[data-studio="website-mark"]',
    solo: '[data-badge="solo"]',
    'two replays': '[data-badge="layers"]',
  };
  await page.waitForFunction(
    (labels) =>
      labels.every(([selector, wanted]) => {
        const label = document.querySelector<HTMLElement>(selector);
        return (label !== null && !label.hidden) === wanted;
      }),
    Object.entries(shownBy).map(
      ([saying, selector]) => [selector, sayings.includes(saying as Saying)] as const,
    ),
  );
}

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

/** Chooses whose covered areas the monitor shows. */
async function choosePlatform(platform: string): Promise<void> {
  await page.click('[data-select="platform-areas"] .select__btn');
  await page.click(`[data-select="platform-areas"] [role="option"][data-value="${platform}"]`);
}

/** The shapes `selector` finds among the safe areas, as [x, y, width, height] in whole pixels of a `width` × `height` video. */
const shapesOver = (selector: string, width: number, height: number): Promise<number[][]> =>
  page.$eval(
    '[data-studio="safe-areas"]',
    (layer, [wanted, videoWidth, videoHeight]) => {
      const picture = layer.getBoundingClientRect();
      const across = videoWidth / picture.width;
      const down = videoHeight / picture.height;
      return [...layer.querySelectorAll(wanted)].map((node) => {
        const box = node.getBoundingClientRect();
        return [
          (box.left - picture.left) * across,
          (box.top - picture.top) * down,
          box.width * across,
          box.height * down,
        ].map(Math.round);
      });
    },
    [selector, width, height] as const,
  );

/** The parts of the monitor's header that are cut off, stick out of it or lie over the one before. */
const crampedInHeader = (): Promise<string[]> =>
  page.$eval('.studio-monhead', (header) => {
    const outer = header.getBoundingClientRect();
    let before = outer.left;
    const cramped: string[] = [];
    for (const part of header.children) {
      const box = part.getBoundingClientRect();
      if (box.width === 0) continue;
      const cut = [part, ...part.querySelectorAll('.select__btn, .val, .studio-badge')].some(
        (node) =>
          node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).display !== 'inline',
      );
      if (cut || box.left < before - 0.5 || box.right > outer.right + 0.5) {
        cramped.push(`${part.textContent} (${box.left}–${box.right} of ${outer.right})`);
      }
      before = box.right;
    }
    return cramped;
  });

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

  it('is offered upright sizes, and told what the platforms do not take', async () => {
    await openStudioWith(
      page,
      false,
      () => undefined,
      ({ timeline }) => {
        const card = cardClipsOf(timeline).at(-1)!;
        card.duration = 200_000 - card.start;
      },
    );
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    const sizes = await page.$$eval(
      '[data-select="export-resolution"] [role="option"]',
      (options) => options.map((option) => (option as HTMLElement).dataset.value),
    );
    expect(sizes).toEqual(['720x1280', '1080x1920', '1440x2560', '2160x3840']);
    expect(await page.textContent('[data-select="export-resolution"] .val')).toBe('1080 × 1920');
    const note = page.locator('[data-export-short-note]');
    // The project's In and Out are 2 seconds apart.
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    expect(await note.isVisible()).toBe(false);
    await page.click('[data-segmented="export-range"] [data-value="whole"]');
    expect(await note.isVisible()).toBe(true);
    expect(await note.textContent()).toBe(
      'Longer than 3 minutes: YouTube will not treat it as a Short',
    );
    const rateNote = page.locator('[data-export-rate-note]');
    expect(await rateNote.isVisible()).toBe(false);
    await page.click('[data-select="export-fps"] .select__btn');
    await page.click('[data-select="export-fps"] [role="option"][data-value="120"]');
    expect(await rateNote.textContent()).toBe('Reels and Threads take 60 fps at most');
    expect([await note.isVisible(), await rateNote.isVisible()]).toEqual([true, true]);
    expect(await page.isEnabled('#export-start')).toBe(true);
    await page.locator('dialog[data-dialog="export"]').screenshot({
      path: path.join(screenshotDir, 'vertical-export-dialog.png'),
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  }, 300_000);

  it('shades what the platform chosen covers of the picture', async () => {
    expect(await page.isVisible('[data-studio="safe-areas"]')).toBe(false);
    await choosePlatform('shorts');
    expect(await shapesOver('.studio-safe__covered', WIDTH, HEIGHT)).toEqual([
      [0, 0, 1080, 185],
      [0, 1610, 1080, 310],
      [0, 185, 55, 1425],
      [1025, 185, 55, 1425],
      [900, 940, 125, 670],
    ]);
    await choosePlatform('all');
    expect(await shapesOver('.studio-safe__covered', WIDTH, HEIGHT)).toEqual([
      [0, 0, 1080, 230],
      [0, 1590, 1080, 330],
      [0, 230, 60, 1360],
      [1020, 230, 60, 1360],
      [880, 790, 140, 800],
    ]);
    await page.screenshot({ path: path.join(screenshotDir, 'vertical-safe-areas.png') });
  }, 120_000);

  it('shades the numbers of Custom, without changing the project', async () => {
    const before = (await savedProject(page)).project.timeline;
    await choosePlatform('custom');
    const field = (side: string) => page.locator(`[data-covered="${side}"]`);
    expect(await field('bottom').inputValue()).toBe('330');
    // The buttons count as the right side.
    expect(await field('right').inputValue()).toBe('200');
    await field('top').fill('150');
    await field('top').press('Tab');
    await field('bottom').fill('5000');
    await field('bottom').press('Enter');
    expect(await field('bottom').inputValue()).toBe('800');
    await field('bottom').fill('400');
    await field('left').fill('0');
    await page
      .locator('[data-select="platform-areas"] [role="listbox"]')
      .screenshot({ path: path.join(screenshotDir, 'vertical-custom-areas.png') });
    // What is still typed counts when the list closes.
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-covered="top"]', { state: 'hidden' });
    const custom = [
      [0, 0, 1080, 150],
      [0, 1520, 1080, 400],
      [880, 150, 200, 1370],
    ];
    expect(await shapesOver('.studio-safe__covered', WIDTH, HEIGHT)).toEqual(custom);
    await openStudioWith(
      page,
      false,
      () => undefined,
      () => {},
    );
    await page.waitForSelector('[data-select="platform-areas"]');
    expect(await page.textContent('[data-select="platform-areas"] .val')).toBe('Custom');
    expect(await shapesOver('.studio-safe__covered', WIDTH, HEIGHT)).toEqual(custom);
    expect((await savedProject(page)).project.timeline).toEqual(before);
    await choosePlatform('all');
  }, 300_000);

  it('moves the elements to the edges once, and takes it back in one step', async () => {
    const button = page.locator('[data-studio="move-to-edges"]');
    const places = async (): Promise<Map<string, number>> =>
      new Map(
        elementClipsOf((await savedProject(page)).project.timeline).map((clip) => [
          clip.id,
          clip.transform.position.value[1],
        ]),
      );
    const canPress = async (): Promise<boolean> =>
      (await button.getAttribute('aria-disabled')) !== 'true';
    const pressable = (wanted: boolean) =>
      untilValue(canPress, (now) => now === wanted, { timeoutMs: 30_000 });
    await choosePlatform('off');
    await pressable(false);
    expect(await button.getAttribute('data-tip')).toBe('Choose a platform in Safe areas first');
    await choosePlatform('shorts');
    await pressable(true);
    const before = await places();
    await button.click();
    await pressable(false);
    const after = await places();
    expect([...after].filter(([id, y]) => y !== before.get(id)).length).toBeGreaterThan(0);
    // Another platform changes what is shaded, not the project.
    await choosePlatform('tiktok');
    expect(await places()).toEqual(after);
    await choosePlatform('shorts');
    await page.locator('.studio-monhead').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Control+KeyZ');
    await pressable(true);
    expect(await places()).toEqual(before);
    await choosePlatform('all');
  }, 120_000);

  it('keeps the header over the monitor whole in a small window, a loop and a solo beside the list', async () => {
    const solo = '.studio-tl [data-act="solo"][data-track]';
    for (const [width, height] of [
      [1920, 1080],
      [1280, 720],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const platform of ['off', 'shorts', 'tiktok', 'reels', 'all', 'custom']) {
        await choosePlatform(platform);
        if (platform === 'custom') await page.keyboard.press('Escape');
        expect(await crampedInHeader(), `${platform} at ${width}`).toEqual([]);
      }
    }
    await choosePlatform('shorts');
    await page.click('[data-studio="loop"]');
    await page.waitForSelector('[data-studio="loop-range"]:not([hidden])');
    await page.click(solo);
    await page.waitForSelector('[data-badge="solo"]');
    expect(await crampedInHeader(), 'with a loop and a solo').toEqual([]);
    await page
      .locator('.studio-monhead')
      .screenshot({ path: path.join(screenshotDir, 'vertical-monitor-header.png') });
    await page.click(solo);
    await page.click('[data-studio="loop"]');
    await page.waitForSelector('[data-studio="loop-range"]', { state: 'hidden' });
    await choosePlatform('all');
    await page.setViewportSize({ width: 1600, height: 900 });
  }, 120_000);

  it('cuts off nothing the header says in a small window, one thing or two at a time', async () => {
    const before = (await savedProject(page)).project.timeline;
    await openStudioWith(
      page,
      false,
      () => undefined,
      ({ timeline }) => {
        // An element that reads another part of the replay than the playfield under it.
        elementClipsOf(timeline).find((clip) => clip.replay !== null)!.replay!.inPoint += 3000;
      },
    );
    await page.setViewportSize({ width: 1280, height: 720 });
    await choosePlatform('shorts');
    await waitForPreview(page, (now) => now.ready);
    const { start } = playfieldClipsOf(before)[0]!;
    await page.evaluate(
      (frame) => window.__ordTestPreview!.seekFrame(frame),
      Math.round((start + 5000) / FRAME_MS),
    );
    const names = Object.keys(SAYINGS) as Saying[];
    const together: Saying[][] = names.flatMap((first, index) => [
      [first],
      ...names.slice(index + 1).map((second) => [first, second]),
    ]);
    // A frame is drawn exactly only while paused, the lower resolution is said only while playing.
    const possible = together.filter(
      (sayings) => !(sayings.includes('lower resolution') && sayings.includes('exact frame')),
    );
    // A picture can be of lower resolution only when zoomed past its own size.
    for (const zoom of ['Fit', '200%']) {
      await page.click('[data-select="monitor-zoom"] .select__btn');
      await page.click(`[data-select="monitor-zoom"] .menu__item:has-text("${zoom}")`);
      for (const sayings of possible) {
        if (sayings.includes('lower resolution') !== (zoom === '200%')) continue;
        await sayInHeader(sayings);
        expect(await crampedInHeader(), sayings.join(' and ')).toEqual([]);
      }
    }
    await sayInHeader(['lower resolution', 'skipped frames']);
    const short = page.locator('[data-studio="zoom-hint"]');
    expect(await short.getAttribute('data-short')).toBe('');
    expect(await short.getAttribute('data-tip')).toMatch(/^Playing at lower resolution\. /);
    await page
      .locator('.studio-monhead')
      .screenshot({ path: path.join(screenshotDir, 'vertical-monitor-header-short.png') });
    await page.evaluate(() => {
      delete window.__ordTestMonitorMarks;
    });
    await page.click('[data-select="monitor-zoom"] .select__btn');
    await page.click('[data-select="monitor-zoom"] .menu__item:has-text("Fit")');
    await choosePlatform('all');
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.timeline = before;
      },
    );
    await page.setViewportSize({ width: 1600, height: 900 });
  }, 300_000);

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
    // A horizontal video has the switch of the title and action areas, not the platforms.
    await page.waitForSelector('[data-studio="safe"]');
    expect(await page.isVisible('[data-studio="safe-areas"]')).toBe(false);
    await page.click('[data-studio="safe"]');
    expect(await shapesOver('.studio-safe__covered', 1920, 1080)).toEqual([]);
    expect(await shapesOver('.studio-safe__area', 1920, 1080)).toEqual([
      [96, 54, 1728, 972],
      [67, 38, 1786, 1004],
    ]);
    await switchTo(upright.id!, WIDTH, HEIGHT);
    await page.waitForSelector('[data-select="platform-areas"]');
    expect(await page.textContent('[data-select="platform-areas"] .val')).toBe('All platforms');
    expect(await shapesOver('.studio-safe__covered', WIDTH, HEIGHT)).toHaveLength(5);
  }, 300_000);
});
