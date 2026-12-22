// A results card over the end of the play, in the running studio with the export's motion blur on.
// The tests share one launch and go on from the state the one before left.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { clipEnd } from '@ord/core/edit';
import type { AnyClip, EditTimeline, SceneClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makePng, solidPng } from '../test-support/images.ts';
import { invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewHash,
  previewPixels,
  tightRange,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { addMediaElement, clickClip } from './studio-elements.ts';
import { rulerBox, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';
import { untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;

const START = '.studio-tl__tools [data-studio="start-here"]';
const END = '.studio-tl__tools [data-studio="end-here"]';

const tracksOf = (timeline: EditTimeline): { id: string; clips: readonly AnyClip[] }[] => [
  ...timeline.video,
  ...timeline.audio,
];
const clipsOf = (timeline: EditTimeline): AnyClip[] =>
  tracksOf(timeline).flatMap((track) => track.clips);
/** Where the last clip of `track` ends (the map plays at the normal rate). */
const endOf = (track: { clips: readonly AnyClip[] }): number =>
  Math.max(0, ...track.clips.map((clip) => clipEnd(clip, 1)));
const cardOf = (timeline: EditTimeline, scene: SceneClip['scene']): SceneClip =>
  clipsOf(timeline).find(
    (clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === scene,
  )!;

const settle = (): Promise<unknown> =>
  waitForPreview(page, (now) => now.ready && now.exact, 120_000);

/** Puts the playhead at video time `ms` with a click on the ruler. */
async function goTo(ms: number): Promise<void> {
  const ruler = await rulerBox(page);
  await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2);
  await settle();
}

/** Types `value` into the field `name` of the inspector. */
async function type(name: string, value: number): Promise<void> {
  const field = page.locator(`[data-studio="inspector"] [data-field="${name}"]`);
  await field.fill(String(value));
  await field.press('Enter');
}

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap(async (app) => {
    await invoke(app.page, 'settings.writePortable', {
      settings: { export: { video: { motionBlur: { enabled: true, frames: 4, shutter: 1 } } } },
    });
    await app.page.reload();
    await app.page.waitForSelector('#beatmap-sets, #library', { timeout: 60_000 });
  }));
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await page.waitForSelector('.tl-clip');
  await settle();
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('ending the video at the playhead', () => {
  it('sets what is behind the results card in the inspector, on that card alone', async () => {
    const before = await savedTimeline(page);
    const intro = cardOf(before, 'beatmapCard');
    const introAt = onFrameGrid(intro.start + 2400);
    const introShown = await previewHash(page, introAt);
    await clickClip(page, cardOf(before, 'results').id);
    await type('behind-dim', 70);
    await type('behind-blur', 28);
    const after = await savedWhen(page, (t) => cardOf(t, 'results').behind?.blur === 28);
    expect(cardOf(after, 'results').behind).toEqual({ dim: 0.7, blur: 28 });
    expect(cardOf(after, 'beatmapCard')).toEqual(intro);
    expect(await previewHash(page, introAt)).toBe(introShown);
  }, 120_000);

  it('moves the card there and ends every track with it, in one step', async () => {
    const before = await savedTimeline(page);
    const card = cardOf(before, 'results');
    await goTo(playStart(before) + 10_000);
    expect(await page.getAttribute(END, 'aria-disabled')).toBeNull();
    await page.click(END);
    const after = await savedWhen(page, (t) => cardOf(t, 'results').start < card.start - 1000);
    const moved = cardOf(after, 'results');
    expect(moved.start).toBeGreaterThan(playStart(before) + 9000);
    expect(moved.duration).toBe(card.duration);
    const end = clipEnd(moved, after.clockRate);
    // Each track that ran to the end of the play or of the card before does so again.
    const reached = tracksOf(before).filter((track) => endOf(track) > card.start - 1);
    const now = new Map(tracksOf(after).map((track) => [track.id, endOf(track)]));
    expect(reached.length).toBeGreaterThan(5);
    for (const track of reached) expect(now.get(track.id), track.id).toBeCloseTo(end, 3);
    await settle();
    await saveShot(page, 'video-ends-end-here');

    expect(await page.getAttribute(END, 'aria-disabled')).toBe('true');
    expect(await page.getAttribute(END, 'data-tip')).toBe('The video already ends here');
    await page.click(END, { force: true });
    expect(await savedTimeline(page)).toEqual(after);

    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('Control+z');
    const undone = await savedWhen(page, (t) => cardOf(t, 'results').start === card.start);
    expect(undone).toEqual(before);
    await page.keyboard.press('Control+Shift+z');
    expect(await savedWhen(page, (t) => cardOf(t, 'results').start === moved.start)).toEqual(after);
  }, 120_000);
});

describeWithFfmpeg('the picture under the card', () => {
  const RED = { x: 100, y: 700, width: 320, height: 180 };
  /** The dark box in the middle of the white picture under the card. */
  const DARK = { x: 480, y: 270, width: 960, height: 540 };
  let red = '';
  let white = '';

  type Colour = readonly [number, number, number];
  const colourAt = (pixels: Buffer, x: number, y: number): Colour => {
    const i = (y * 1920 + x) * 4;
    return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
  };
  /** The frame at `ms`, once the picture at (`x`, `y`) has the colour `is` (it is loaded when first drawn). */
  async function pixelsOnce(
    ms: number,
    { x, y }: { x: number; y: number },
    is: (colour: Colour) => boolean,
  ): Promise<Buffer> {
    let pixels: Buffer = Buffer.alloc(0);
    await untilValue(
      async () => {
        pixels = await previewPixels(page, ms);
        return colourAt(pixels, x, y);
      },
      is,
      { intervalMs: 500 },
    );
    return pixels;
  }
  const withRed = (ms: number): Promise<Buffer> =>
    pixelsOnce(
      ms,
      { x: RED.x + RED.width / 2, y: RED.y + RED.height / 2 },
      ([r, g, b]) => r > 150 && g < 100 && b < 100,
    );

  /** Opens the project with `behind` on the results card, and the white picture under it or not. */
  async function open(behind: SceneClip['behind'], whiteUnder: boolean): Promise<number> {
    const card = cardOf(await savedTimeline(page), 'results');
    await openStudioWith(
      page,
      false,
      () => undefined,
      ({ timeline }) => {
        for (const clip of clipsOf(timeline)) {
          if (clip.kind === 'scene' && clip.id === card.id) {
            delete clip.behind;
            if (behind !== undefined) clip.behind = behind;
          }
          if (clip.kind !== 'element' || (clip.id !== red && clip.id !== white)) continue;
          clip.start = card.start;
          clip.duration = card.duration;
          clip.transform.rect = clip.id === red ? RED : { x: 0, y: 0, width: 1920, height: 1080 };
          clip.disabled = clip.id === white && !whiteUnder;
        }
        const { video } = timeline;
        const holding = (id: string): number =>
          video.findIndex((track) => track.clips.some((clip) => clip.id === id));
        // Under the whole folder of the card's track: the tracks of a folder stay together.
        const { group } = video[holding(card.id)]!;
        const under =
          group === null ? holding(card.id) : video.findIndex((track) => track.group === group);
        if (holding(white) > under) video.splice(under, 0, ...video.splice(holding(white), 1));
      },
    );
    await settle();
    return onFrameGrid(card.start + 2500);
  }

  beforeAll(async () => {
    const under = path.join(launched.tempDir, 'under.png');
    const above = path.join(launched.tempDir, 'above.png');
    const dark = (x: number, y: number): boolean =>
      x >= DARK.x && x < DARK.x + DARK.width && y >= DARK.y && y < DARK.y + DARK.height;
    await writeFile(
      under,
      makePng(960, 540, (x, y) => (dark(2 * x, 2 * y) ? [0, 0, 0, 255] : [255, 255, 255, 255])),
    );
    await writeFile(above, solidPng(64, 36, [220, 30, 30, 255]));
    white = await addMediaElement(launched, under);
    red = await addMediaElement(launched, above);
  }, 180_000);

  it('is blurred over a clear edge, with no dark border at the sides of the frame', async () => {
    const isWhite = (colour: Colour): boolean => colour.every((value) => value >= 250);
    const corner = { x: 4, y: 4 };
    const sharp = await pixelsOnce(await open(undefined, true), corner, isWhite);
    const blurred = await pixelsOnce(
      await open({ dim: 0, blur: 28 }, true),
      corner,
      (colour) => colour[0] > 100,
    );
    await saveShot(page, 'video-ends-blurred-edge');

    let clearRows = 0;
    const edges = [
      { white: DARK.x - 6, black: DARK.x + 6 },
      { white: DARK.x + DARK.width + 6, black: DARK.x + DARK.width - 6 },
    ];
    for (const { white: outside, black: inside } of edges) {
      for (let y = DARK.y + 60; y < DARK.y + DARK.height - 60; y++) {
        // Not where the card draws over the edge.
        if (!isWhite(colourAt(sharp, outside, y)) || colourAt(sharp, inside, y)[0] > 5) continue;
        clearRows++;
        expect(colourAt(blurred, outside, y)[0], `${outside}, ${y}`).toBeLessThan(230);
        expect(colourAt(blurred, inside, y)[0], `${inside}, ${y}`).toBeGreaterThan(25);
      }
    }
    expect(clearRows).toBeGreaterThan(100);

    const sides = [
      ...Array.from({ length: 1920 }, (_, x) => [x, 0, x, 1079]),
      ...Array.from({ length: 1080 }, (_, y) => [0, y, 1919, y]),
    ].flatMap(([x0, y0, x1, y1]) => [
      { x: x0!, y: y0! },
      { x: x1!, y: y1! },
    ]);
    const clear = sides.filter(({ x, y }) => isWhite(colourAt(sharp, x, y)));
    expect(clear.length).toBeGreaterThan(sides.length / 2);
    const darkened = clear.filter(({ x, y }) => colourAt(blurred, x, y)[0] < 245);
    expect(darkened.slice(0, 5)).toEqual([]);
  }, 300_000);

  it('is dimmed and blurred, and a track above the card is not', async () => {
    const rect = RED;
    const plain = await withRed(await open(undefined, false));
    const dimmed = await withRed(await open({ dim: 0.7, blur: 28 }, false));
    let above = 0;
    let differ = 0;
    let light = 0;
    for (let i = 0; i < plain.length; i += 4) {
      const [x, y] = [(i / 4) % 1920, Math.floor(i / 4 / 1920)];
      const same = [0, 1, 2].every((c) => plain[i + c] === dimmed[i + c]);
      const inside =
        x > rect.x && x < rect.x + rect.width - 1 && y > rect.y && y < rect.y + rect.height - 1;
      if (inside && !same) above++;
      if (!inside && !same) differ++;
      if (!inside)
        light +=
          dimmed[i]! + dimmed[i + 1]! + dimmed[i + 2]! - plain[i]! - plain[i + 1]! - plain[i + 2]!;
    }
    expect(above).toBe(0);
    expect(differ).toBeGreaterThan(10_000);
    expect(light).toBeLessThan(0);
    await saveShot(page, 'video-ends-behind');
  }, 300_000);

  it('is in the export what it is in the preview', async () => {
    const card = cardOf((await savedProject(page)).project.timeline, 'results');
    const tight = tightRange(onFrameGrid(card.start), {
      span: 4000,
      scenarios: [
        { name: 'coming in', at: 200 },
        { name: 'in full', at: 2500 },
      ],
    });
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.inOut = { in: tight.start, out: tight.start + tight.comparison.span };
      },
    );
    await settle();
    // The export has the picture above the card from its first frame.
    await withRed(onFrameGrid(card.start + 2500));
    const { unequal } = await comparePreviewWithExport(page, tight.start, tight.comparison);
    expect(unequal).toEqual([]);
  }, 600_000);
});

describe('the ruler’s menu', () => {
  const item = (name: string): string => `.menu [data-item="${name}"]`;
  const openAt = async (ms: number): Promise<void> => {
    const ruler = await rulerBox(page);
    await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2, {
      button: 'right',
    });
    await page.waitForSelector(item('start-here'));
  };

  it('greys out both before the play, with the reason, as the buttons are', async () => {
    const before = await savedTimeline(page);
    await goTo(1000);
    await openAt(1000);
    for (const name of ['start-here', 'end-here']) {
      expect(await page.getAttribute(item(name), 'aria-disabled'), name).toBe('true');
      expect(await page.getAttribute(item(name), 'data-tip'), name).toBe(
        'Move the playhead into the play',
      );
    }
    await page.keyboard.press('Escape');
    for (const button of [START, END]) {
      expect(await page.getAttribute(button, 'data-tip')).toBe('Move the playhead into the play');
    }
    expect(await savedTimeline(page)).toEqual(before);
  });

  it('starts the video at the time under the pointer, and leaves the intro cards', async () => {
    const before = await savedTimeline(page);
    const play = clipsOf(before).find((clip) => clip.kind === 'playfield')!;
    await openAt(play.start + 4000);
    await page.click(item('start-here'));
    const after = await savedWhen(
      page,
      (t) => cardOf(t, 'results').start < cardOf(before, 'results').start - 1000,
    );
    const now = clipsOf(after).find((clip) => clip.id === play.id)!;
    if (play.kind !== 'playfield' || now.kind !== 'playfield') throw new Error('no play');
    expect(now.start).toBe(play.start);
    expect(now.inPoint - play.inPoint).toBeGreaterThan(3500);
    for (const scene of ['playerCard', 'beatmapCard'] as const) {
      expect(cardOf(after, scene)).toEqual(cardOf(before, scene));
    }
  });
});
