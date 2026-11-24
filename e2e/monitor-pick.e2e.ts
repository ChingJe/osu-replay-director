// End-to-end check of picking and dragging on the studio's monitor, on a synthetic map played
// by Auto: a video of one colour (the "webcam", made by ffmpeg at test time) and a border-only
// picture (made in code) are added over the same box. A click in the middle of the box picks
// the video under the empty picture, a click on the border the picture; a click again on the
// same spot goes a layer deeper and wraps; the right-click list names everything under the
// pointer front to back and outlines a row on hover; the pointer outlines in amber what a click
// would pick; Ctrl selects two, which move together by a drag in their shared box and come back
// with one Ctrl+Z; a group has no box on the monitor and a click on its row selects its clips;
// a scaled and turned member stays under the pointer while it is dragged; a locked track cannot
// be picked; dragging an animated clip sets a keyframe; and a picture in picture is made by
// splitting the play, moving the half to a new track and scaling it down. Screenshots at
// 1920×1080 and 1280×720 go to test-results/e2e.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { EditTimeline, VideoClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makePng } from '../test-support/images.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { nextFrames, waitForStableLayout } from './layout.ts';
import { addElement, addMediaElement, openAutoStudio, placeElement } from './studio-elements.ts';
import { makeVideo } from './test-videos.ts';
import { rulerBox, savedTimeline, savedWhen } from './timeline-parts.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;
let webcam: string;
let frame: string;

/** Where the two elements are: the box an element added is given, 320×180 at (800, 450). */
const BOX = { x: 800, y: 450, width: 320, height: 180 };
const MIDDLE = { x: BOX.x + BOX.width / 2, y: BOX.y + BOX.height / 2 };
/** On the picture's border, which is 8 of its 100 pixels wide: 25 reference pixels. */
const BORDER = { x: BOX.x + 10, y: MIDDLE.y };

/**
 * A spot over nothing added: a click there leaves the next click on a spot of the box a first
 * one.
 */
const AWAY = { x: 200, y: 900 };

const SIZES = [
  [1920, 1080],
  [1280, 720],
] as const;

const MONITOR = '[data-studio="monitor"]';

/** A page point of the reference point (`x`, `y`) of the monitor, and the monitor's scale. */
async function onMonitor(ref: { x: number; y: number }): Promise<{ x: number; y: number }> {
  const box = (await page.locator(MONITOR).boundingBox())!;
  const scale = box.width / 1920;
  return { x: box.x + ref.x * scale, y: box.y + ref.y * scale };
}

async function monitorScale(): Promise<number> {
  return (await page.locator(MONITOR).boundingBox())!.width / 1920;
}

/** Sets the window's size and waits for the layout to settle. */
async function setSize(width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await waitForStableLayout(page, ['.playback-stage canvas', '[data-studio="timeline"]']);
}

/** Saves the screenshot `name` for the window size `width`×`height`. */
async function shoot(name: string, width: number, height: number): Promise<void> {
  await saveShot(page, `monitor-${name}-${width}x${height}`);
}

/** The screenshots `name` at both sizes (`prepare` brings the page to the state to show). */
async function shots(name: string, prepare: () => Promise<void> = async () => {}): Promise<void> {
  for (const [width, height] of SIZES) {
    await setSize(width, height);
    await prepare();
    await shoot(name, width, height);
  }
  await setSize(1600, 900);
}

/** Waits until the timeline marks exactly `ids` of the added clips as selected. */
async function expectTimelineSelected(ids: readonly string[]): Promise<void> {
  await page.waitForFunction(
    ([wanted, ...all]) => {
      const marked = (id: string) =>
        document.querySelector(`[data-clip="${id}"]`)?.getAttribute('aria-selected') === 'true';
      return all.every((id) => marked(id) === (wanted as string).split(',').includes(id));
    },
    [ids.join(','), webcam, frame] as const,
  );
}

/** The clips selected on the monitor, as it draws them. */
async function selected(): Promise<(string | null)[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-studio="selection"], [data-studio="selection-item"]')].map(
      (node) => node.getAttribute('data-monitor-clip'),
    ),
  );
}

async function clips(): Promise<(VideoClip & { track: string })[]> {
  const timeline: EditTimeline = await savedTimeline(page);
  return timeline.video.flatMap((track) =>
    track.clips.map((clip) => ({ ...clip, track: track.id })),
  );
}

/** The clip `id`. */
async function clipOfElement(id: string): Promise<VideoClip & { track: string }> {
  const found = (await clips()).find((clip) => clip.id === id);
  if (found === undefined) throw new Error(`No clip ${id}`);
  return found;
}

/** The position of the clip `id`. */
async function positionOf(id: string): Promise<[number, number]> {
  const clip = (await clips()).find((entry) => entry.id === id)!;
  return clip.transform.position.value as [number, number];
}

async function click(
  ref: { x: number; y: number },
  options: { modifiers?: ('Control' | 'Alt')[]; button?: 'left' | 'right' } = {},
): Promise<void> {
  const at = await onMonitor(ref);
  // The mouse's own click takes no modifiers: the keys are held around it.
  for (const key of options.modifiers ?? []) await page.keyboard.down(key);
  await page.mouse.click(
    at.x,
    at.y,
    options.button === undefined ? {} : { button: options.button },
  );
  for (const key of options.modifiers ?? []) await page.keyboard.up(key);
}

/** The name and tag of what is selected alone, "Video · V9 · VID". */
async function selectedLabel(): Promise<string> {
  return (await page.locator('[data-studio="selection"] .studio-sel__tag').textContent()) ?? '';
}

/** Presses on `ref`, moves by (`dx`, `dy`) page pixels with Alt held (no snapping) and lets go. */
async function dragFrom(
  ref: { x: number; y: number },
  dx: number,
  dy: number,
  alt = true,
): Promise<{ x: number; y: number }> {
  const at = await onMonitor(ref);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(at.x + dx, at.y + dy, { steps: 8 });
  await page.mouse.up();
  if (alt) await page.keyboard.up('Alt');
  return at;
}

/**
 * What the page looks like now, for the message of a failed check: a drag that lands off its
 * mark has been seen only in full runs, and this is what tells the cause apart (the window, the
 * monitor, what is selected, and the transform of the two clips a field edit could have reached).
 */
async function pageState(): Promise<string> {
  const timeline = await savedTimeline(page);
  const transforms = timeline.video.flatMap((track) =>
    track.clips
      .filter((clip) => clip.id === webcam || clip.kind === 'playfield')
      .map((clip) => ({
        clip: clip.id === webcam ? 'webcam' : `${clip.kind}:${clip.id}`,
        scale: clip.transform.scale.value,
        rotation: clip.transform.rotation.value,
        position: clip.transform.position.value,
      })),
  );
  const box = await page.locator(MONITOR).boundingBox();
  return JSON.stringify({
    viewport: page.viewportSize(),
    monitor: box,
    selected: await selected(),
    transforms,
  });
}

/** The centre of the selection box, page pixels. */
async function selectionCentre(): Promise<{ x: number; y: number }> {
  const box = (await page.locator('[data-studio="selection"]').boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A page point on the selected box where the amber outline is on the webcam. */
async function webcamSpot(): Promise<{ x: number; y: number }> {
  const box = (await page.locator('[data-studio="selection"]').boundingBox())!;
  for (const fx of [0.5, 0.35, 0.65, 0.2, 0.8]) {
    for (const fy of [0.5, 0.3, 0.7, 0.15, 0.85]) {
      const at = { x: box.x + box.width * fx, y: box.y + box.height * fy };
      await page.mouse.move(at.x + 4, at.y);
      await page.mouse.move(at.x, at.y);
      await nextFrames(page);
      const clip = await page.evaluate(() =>
        document
          .querySelector('[data-studio="hover"]:not([hidden])')
          ?.getAttribute('data-monitor-clip'),
      );
      if (clip === webcam) return at;
    }
  }
  throw new Error('The webcam is outlined nowhere on its box');
}

/** Moves the playhead to video time `ms` with a click on the ruler. */
async function seekVideo(ms: number): Promise<void> {
  const ruler = await rulerBox(page);
  const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
  await page.mouse.click(ruler.x + ms * px, ruler.y + ruler.height / 2);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  const folder = path.join(launched.tempDir, 'media');
  await mkdir(folder, { recursive: true });
  const video = path.join(folder, 'Webcam.mp4');
  makeVideo(video, ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'], ['-c:a', 'aac']);
  const border = path.join(folder, 'Frame.png');
  const { writeFile } = await import('node:fs/promises');
  await writeFile(
    border,
    makePng(100, 50, (x, y) =>
      x < 8 || y < 8 || x >= 92 || y >= 42 ? [255, 255, 255, 255] : [0, 0, 0, 0],
    ),
  );
  await openAutoStudio(launched);
  const cam = await addMediaElement(launched, video);
  const picture = await addMediaElement(launched, border);
  webcam = (await clipOfElement(cam)).id;
  frame = (await clipOfElement(picture)).id;
  // The playhead a little way into the play, where the HUD and the added clips are all there.
  const play = (await clips()).find((clip) => clip.kind === 'playfield')!;
  await seekVideo(play.start + 3000);
  // Nothing selected, the pointer off the picture.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
});

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('picking and dragging on the monitor', () => {
  it('outlines in amber what a click would pick, with its name', async () => {
    const at = await onMonitor(BORDER);
    await page.mouse.move(at.x, at.y);
    await page.waitForSelector('[data-studio="hover"]:not([hidden])');
    expect(await page.locator('[data-studio="hover"]').getAttribute('data-monitor-clip')).toBe(
      frame,
    );
    expect(await page.locator('.studio-hover__tag').textContent()).toMatch(/ · V\d+ · IMG$/);
    await shots('hover', async () => {
      const again = await onMonitor(BORDER);
      await page.mouse.move(again.x + 1, again.y);
      await page.mouse.move(again.x, again.y);
      await page.waitForSelector('[data-studio="hover"]:not([hidden])');
    });
    // The middle of the box is the video: the picture there is empty.
    const middle = await onMonitor(MIDDLE);
    await page.mouse.move(middle.x, middle.y);
    await page.waitForFunction(
      (id) =>
        document.querySelector('[data-studio="hover"]')?.getAttribute('data-monitor-clip') === id,
      webcam,
    );
  });

  it('picks the video through the empty middle of the picture, the picture at its border', async () => {
    await click(MIDDLE);
    await expect.poll(selected).toEqual([webcam]);
    expect(await selectedLabel()).toMatch(/ · V\d+ · VID$/);
    await shots('pick-through', async () => {
      await page.mouse.move(2, 2);
    });
    await click(BORDER);
    await expect.poll(selected).toEqual([frame]);
    expect(await selectedLabel()).toMatch(/ · V\d+ · IMG$/);
    // The timeline selects the same clip.
    await expectTimelineSelected([frame]);
  });

  it('lists what is under the pointer front to back, and outlines a row on hover', async () => {
    await click(BORDER, { button: 'right' });
    const rows = page.locator('.menu__item[data-item^="pick-"]');
    await rows.first().waitFor();
    const notes = await rows.locator('.shortcut').allTextContents();
    expect(notes[0]).toMatch(/IMG$/);
    expect(notes[1]).toMatch(/VID$/);
    // The background is the last of them, the play above it.
    expect(notes.at(-1)).toMatch(/BG$/);
    expect(notes.at(-2)).toMatch(/PLAY$/);
    await rows.nth(1).hover();
    await page.waitForFunction(
      (id) =>
        document
          .querySelector('[data-studio="hover"]:not([hidden])')
          ?.getAttribute('data-monitor-clip') === id,
      webcam,
    );
    await shots('list', async () => {
      await page.keyboard.press('Escape');
      await click(BORDER, { button: 'right' });
      await page.locator('.menu__item[data-item^="pick-"]').nth(1).hover();
    });
    // A click on a row selects it.
    await rows.nth(1).click();
    await expect.poll(selected).toEqual([webcam]);
  });

  it('goes a layer deeper on a second click on the same spot, and wraps', async () => {
    await click(BORDER, { button: 'right' });
    const names = await page
      .locator('.menu__item[data-item^="pick-"]')
      .evaluateAll((nodes) => nodes.map((node) => node.firstChild?.nextSibling?.textContent ?? ''));
    await page.keyboard.press('Escape');
    expect(names.length).toBeGreaterThanOrEqual(3);
    // Away from the spot first, so that the next click is a first one.
    await click({ x: BORDER.x, y: BORDER.y + 60 });
    const seen: string[] = [];
    for (let n = 0; n <= names.length; n++) {
      await click(BORDER);
      await expect.poll(async () => (await selected()).length).toBe(1);
      seen.push(((await selectedLabel()).split(' · ')[0] ?? '').trim());
    }
    const order = names.map((name) => name.trim());
    expect(seen.slice(0, names.length)).toEqual(order);
    expect(seen.at(-1)).toBe(order[0]);
    // Alt picks the layer directly beneath the one selected: the one after it in the list.
    await click(BORDER);
    const first = ((await selectedLabel()).split(' · ')[0] ?? '').trim();
    await click(BORDER, { modifiers: ['Alt'] });
    const beneath = ((await selectedLabel()).split(' · ')[0] ?? '').trim();
    expect(order.indexOf(beneath)).toBe((order.indexOf(first) + 1) % order.length);
  });

  it('drags the clip selected when pressed again on the spot it was picked from', async () => {
    await click(AWAY);
    await click(MIDDLE);
    await expect.poll(selected).toEqual([webcam]);
    const scale = await monitorScale();
    // A press and a drag on the very spot of the click moves the webcam, not the layer under it.
    await dragFrom(MIDDLE, 50, 30);
    await expect.poll(selected).toEqual([webcam]);
    const moved = await positionOf(webcam);
    expect(moved[0]).toBeCloseTo(50 / scale, 0);
    expect(moved[1]).toBeCloseTo(30 / scale, 0);
    await page.keyboard.press('Control+KeyZ');
    await expect.poll(() => positionOf(webcam)).toEqual([0, 0]);
    // A click that moves nothing goes a layer deeper instead.
    await click(MIDDLE);
    await expect.poll(async () => (await selected())[0]).not.toBe(webcam);
    expect(await positionOf(webcam)).toEqual([0, 0]);
  });

  it('selects two with Ctrl, moves them together in their shared box, and undoes it in one step', async () => {
    await click(AWAY);
    await click(MIDDLE);
    await click(BORDER, { modifiers: ['Control'] });
    await expect.poll(async () => new Set(await selected()).size).toBe(2);
    expect(new Set(await selected())).toEqual(new Set([webcam, frame]));
    await page.waitForSelector('[data-studio="multi-box"]');
    await expectTimelineSelected([frame, webcam]);
    await shots('multi');
    const scale = await monitorScale();
    await dragFrom(MIDDLE, 80, 40);
    const [a, b] = await Promise.all([positionOf(webcam), positionOf(frame)]);
    // Both moved by the pointer's move, in reference pixels.
    expect(a[0]).toBeCloseTo(80 / scale, 0);
    expect(a[1]).toBeCloseTo(40 / scale, 0);
    expect(b).toEqual(a);
    await page.keyboard.press('Control+KeyZ');
    await expect.poll(() => positionOf(webcam)).toEqual([0, 0]);
    expect(await positionOf(frame)).toEqual([0, 0]);
    // A press in the shared box that moves nothing picks only what is under it.
    await click(MIDDLE);
    await expect.poll(selected).toEqual([webcam]);
    // Esc clears the selection.
    await page.keyboard.press('Escape');
    await expect.poll(selected).toEqual([]);
  });

  it('snaps a dragged box to the frame’s centre with a guide, and not with Alt', async () => {
    await page.locator(`[data-clip="${webcam}"]`).click();
    await expect.poll(selected).toEqual([webcam]);
    /**
     * The page pixels the guides across `axis` are drawn at (the box's edges snap as well as its
     * centre).
     */
    const guidesAt = async (axis: 'x' | 'y'): Promise<number[]> => {
      const boxes = await page
        .locator(`.studio-guide--${axis}`)
        .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
      return boxes.map((box) => (axis === 'x' ? box.x + box.width / 2 : box.y + box.height / 2));
    };
    /** A guide runs through the centre of the picture on each axis, within a pixel. */
    const expectCentred = async (): Promise<void> => {
      const monitor = (await page.locator(MONITOR).boundingBox())!;
      const centre = { x: monitor.x + monitor.width / 2, y: monitor.y + monitor.height / 2 };
      for (const axis of ['x', 'y'] as const) {
        const nearest = Math.min(
          ...(await guidesAt(axis)).map((at) => Math.abs(at - centre[axis])),
        );
        expect(nearest).toBeLessThan(1);
      }
    };
    // The box is centred on the frame already; pulled a few pixels off, it snaps back to the
    // centre and the guides show. The window has its size before the drag begins, and the press is
    // on another spot than the last click.
    for (const [width, height] of SIZES) {
      await setSize(width, height);
      const press = { x: MIDDLE.x + 40, y: MIDDLE.y };
      const at = await onMonitor(press);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x + 60, at.y + 30, { steps: 6 });
      // Back to 1.5 reference pixels off the centre: nearer to it than to any other box's centre
      // or edge, whatever the monitor's size (a pixel or two of the page are a few reference
      // pixels on a small monitor, and another box's centre may be nearer than the frame's).
      const near = 1.5 * (await monitorScale());
      await page.mouse.move(at.x + near, at.y + near, { steps: 6 });
      await page.waitForSelector('.studio-guide--x');
      await page.waitForSelector('.studio-guide--y');
      await expectCentred();
      await shoot('snap', width, height);
      if (width === SIZES[0][0]) {
        // A window resized in the middle of a drag moves the guides with the picture.
        await setSize(1280, 720);
        await expectCentred();
        await setSize(width, height);
      }
      await page.mouse.up();
      await expect.poll(() => positionOf(webcam)).toEqual([0, 0]);
    }
    await setSize(1600, 900);
    // With Alt (held after the press) the box goes where the pointer goes.
    const scale = await monitorScale();
    await dragFrom({ x: MIDDLE.x - 40, y: MIDDLE.y }, 12, 3);
    const moved = await positionOf(webcam);
    expect(moved[0]).toBeCloseTo(12 / scale, 0);
    expect(moved[1]).toBeCloseTo(3 / scale, 0);
    await page.keyboard.press('Control+KeyZ');
    await expect.poll(() => positionOf(webcam)).toEqual([0, 0]);
  });

  it('has no box for a group, and a click on its row selects its clips', async () => {
    await click(AWAY);
    await click(MIDDLE);
    await click(BORDER, { modifiers: ['Control'] });
    await expect.poll(async () => new Set(await selected()).size).toBe(2);
    await page.click('[data-studio="group"]');
    // The new group's name is typed at once.
    await page.waitForSelector('input.tl-rename');
    await page.keyboard.press('Enter');
    const timeline = () => savedTimeline(page);
    const group = async () => (await timeline()).groups.find((g) => g.name === 'Group')!;
    await expect.poll(async () => (await group()) !== undefined).toBe(true);
    // A group is a folder: the monitor draws neither a box nor a pivot for it.
    await click(AWAY);
    await page.locator(`[data-group-head="${(await group()).id}"]`).click();
    await expect.poll(async () => new Set(await selected()).size).toBe(2);
    expect(await page.locator('[data-studio="group-box"], [data-studio="pivot"]').count()).toBe(0);
    await shots('group');
    // From there it is an ordinary selection: a drag in the shared box moves both.
    const before = await positionOf(webcam);
    const box = (await page.locator('[data-studio="multi-box"]').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.keyboard.down('Alt');
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 30, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    const scale = await monitorScale();
    const after = await positionOf(webcam);
    expect(after[0] - before[0]).toBeCloseTo(60 / scale, 0);
    expect(after[1] - before[1]).toBeCloseTo(30 / scale, 0);
    // Ungroup keeps the clips where they are.
    await page.keyboard.press('Control+Shift+KeyG');
    await expect
      .poll(async () => (await timeline()).groups.some((g) => g.name === 'Group'))
      .toBe(false);
    expect(await positionOf(webcam)).toEqual(after);
    // Ctrl+Z takes back the ungroup, the move and the group: the clips are where they were.
    for (let step = 0; step < 3; step += 1) await page.keyboard.press('Control+KeyZ');
    await expect.poll(() => positionOf(webcam)).toEqual(before);
    await expect
      .poll(async () => (await timeline()).groups.some((g) => g.name === 'Group'))
      .toBe(false);
  });

  it('keeps a scaled and turned member under the pointer', async () => {
    await click(AWAY);
    await click(MIDDLE);
    await expect.poll(selected).toEqual([webcam]);
    // The monitor outlines a pick at once, but the inspector is drawn on the next frame: until
    // then its fields are the previous selection's (the play's), and an edit would reach that.
    await nextFrames(page);
    const setField = (name: string, value: number) =>
      page.evaluate(
        ([field, number]) => {
          const input = document.querySelector(`[data-field="${field}"]`) as HTMLInputElement;
          input.value = String(number);
          input.dispatchEvent(new Event('change'));
        },
        [name, value] as const,
      );
    await page.waitForSelector('[data-field="prop-scale"]');
    // Scaled 150 % and turned 20° (the fields are in percent and degrees).
    await setField('prop-scale', 150);
    await setField('prop-rotation', 20);
    // The page reacts to an input on the next frame: the box, the pointer's pick and the drag
    // are read after it, not before.
    await nextFrames(page);
    // A member picked and dragged follows the pointer to within a pixel.
    const start = await selectionCentre();
    const press = { x: start.x, y: start.y };
    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await page.keyboard.down('Alt');
    await page.mouse.move(press.x + 50, press.y + 25, { steps: 8 });
    await nextFrames(page);
    const during = await selectionCentre();
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await nextFrames(page);
    const state = await pageState();
    expect(Math.abs(during.x - (start.x + 50)), state).toBeLessThanOrEqual(1);
    expect(Math.abs(during.y - (start.y + 25)), state).toBeLessThanOrEqual(1);
    const after = await selectionCentre();
    expect(Math.abs(after.x - (start.x + 50))).toBeLessThanOrEqual(1);
    expect(Math.abs(after.y - (start.y + 25))).toBeLessThanOrEqual(1);
  });

  it('cannot pick a clip on a locked track', async () => {
    const clip = (await clips()).find((entry) => entry.id === webcam)!;
    await page.click(`[data-act="lock"][data-track="${clip.track}"]`);
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(`[data-act="lock"][data-track="${id}"]`)
          ?.getAttribute('aria-pressed') === 'true',
      clip.track,
    );
    await page.keyboard.press('Escape');
    // The webcam is still drawn at its place, but the click goes to what is under it.
    await click(AWAY);
    await click(MIDDLE);
    await expect.poll(async () => (await selected()).length).toBe(1);
    expect(await selected()).not.toContain(webcam);
    await page.click(`[data-act="lock"][data-track="${clip.track}"]`);
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(`[data-act="lock"][data-track="${id}"]`)
          ?.getAttribute('aria-pressed') === 'false',
      clip.track,
    );
  });

  it('sets a keyframe when an animated clip is dragged', async () => {
    // The webcam was moved by the drags before: it is selected on the timeline.
    await page.locator(`[data-clip="${webcam}"]`).click();
    await expect.poll(selected).toEqual([webcam]);
    await page.waitForSelector('[data-prop="position"] [data-act="prop-key-toggle"]');
    await page.click('[data-prop="position"] [data-act="prop-key-toggle"]');
    await expect
      .poll(
        async () => (await clips()).find((c) => c.id === webcam)!.transform.position.keys.length,
      )
      .toBe(1);
    // Later in the clip, a drag adds a second keyframe with the dragged value.
    const clip = (await clips()).find((entry) => entry.id === webcam)!;
    await seekVideo(clip.start + 1500);
    await expect.poll(selected).toEqual([webcam]);
    // Earlier drags moved the pictures about: the press is where the outline is on the webcam.
    const centre = await webcamSpot();
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    await page.mouse.move(centre.x + 40, centre.y + 20, { steps: 6 });
    await page.mouse.up();
    await expect
      .poll(
        async () => (await clips()).find((c) => c.id === webcam)!.transform.position.keys.length,
      )
      .toBe(2);
  });

  it('makes a picture in picture: split, move to a new track, scale down', async () => {
    // Taller than the other tests: the playfield track is near the bottom of the lanes, and the
    // new track at the top, so that both are on screen clear of the lanes' scroll bar.
    const size = page.viewportSize()!;
    await setSize(size.width, 1100);
    const play = (await clips()).find((clip) => clip.kind === 'playfield')!;
    await page.locator(`[data-clip="${play.id}"]`).click();
    await seekVideo(play.start + 2000);
    await page.keyboard.press('Control+KeyK');
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-lane="playfield"] [data-kind="playfield"]').length === 2,
    );
    const halves = (await clips()).filter((clip) => clip.kind === 'playfield');
    const right = halves.sort((a, b) => a.start - b.start)[1]!;
    await page.click('[data-act="add-video"]');
    const added = (await savedTimeline(page)).video.find((track) => track.clips.length === 0)!;
    const beforeDrag = await savedTimeline(page);
    // Drag the right half up to the new track.
    const from = (await page.locator(`[data-clip="${right.id}"]`).boundingBox())!;
    const lane = (await page.locator(`[data-lane="${added.id}"]`).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, lane.y + lane.height / 2, { steps: 10 });
    await page.mouse.up();
    await expect
      .poll(async () => (await clips()).find((clip) => clip.id === right.id)!.track)
      .toBe(added.id);
    // Its sound (linked to the half) stays on its audio track at the matching time; the whole
    // link is still selected, and one undo takes the move back.
    const afterDrag = await savedTimeline(page);
    const link = afterDrag.links.find((entry) => entry.clips.includes(right.id))!;
    const soundId = link.clips.find((id) => id !== right.id)!;
    const soundTrack = (timeline: EditTimeline) =>
      timeline.audio.find((track) => track.clips.some((clip) => clip.id === soundId))!;
    const moved = (await clips()).find((clip) => clip.id === right.id)!;
    expect(soundTrack(afterDrag).clips.find((clip) => clip.id === soundId)!.start).toBeCloseTo(
      moved.start,
      3,
    );
    expect(soundTrack(beforeDrag).id).toBe(soundTrack(afterDrag).id);
    const selectedClips = await page
      .locator('.tl-clip[aria-selected="true"]')
      .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.clip!));
    expect(selectedClips.sort()).toEqual([soundId, right.id].sort());
    await page.keyboard.press('Control+KeyZ');
    await expect
      .poll(async () => (await clips()).find((clip) => clip.id === right.id)!.track)
      .toBe(right.track);
    await page.keyboard.press('Control+Shift+KeyZ');
    await expect
      .poll(async () => (await clips()).find((clip) => clip.id === right.id)!.track)
      .toBe(added.id);
    // The playhead goes into the moved half; its corner is dragged in on the monitor.
    await seekVideo(right.start + 500);
    await click({ x: 100, y: 100 });
    await expect.poll(selected).toEqual([right.id]);
    const handle = async (name: string) => {
      const box = (await page
        .locator(`[data-studio="selection"] [data-handle="${name}"]`)
        .boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    // The corner across stays; the grabbed corner goes 40 % of the way to it from the other.
    const anchor = await handle('nw');
    const grab = await handle('se');
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    await page.keyboard.down('Alt');
    await page.mouse.move(
      anchor.x + (grab.x - anchor.x) * 0.4,
      anchor.y + (grab.y - anchor.y) * 0.4,
      { steps: 8 },
    );
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expect
      .poll(async () => {
        const scaled = (await clips()).find((clip) => clip.id === right.id)!;
        return Number((scaled.transform.scale.value as number).toFixed(1));
      })
      .toBeCloseTo(0.4, 1)
      .catch(async (error: unknown) => {
        throw new Error(`${String(error)}\n${await pageState()}`);
      });
    await shots('pip');
    await setSize(size.width, size.height);
  });

  /** The clip the amber outline names while the pointer is over the reference point `ref`. */
  async function hoveredAt(ref: { x: number; y: number }): Promise<string | null> {
    const at = await onMonitor(ref);
    // A move away first: the outline is worked out for the pointer's new place.
    await page.mouse.move(at.x + 7, at.y + 7);
    await page.mouse.move(at.x, at.y);
    // The outline follows the pointer on the page's next frame.
    await nextFrames(page);
    return page.evaluate(() => {
      const node = document.querySelector('[data-studio="hover"]:not([hidden])');
      return node === null ? null : node.getAttribute('data-monitor-clip');
    });
  }

  it('picks a text where its lines are and not elsewhere in its box', async () => {
    const id = await addElement(page, 'text');
    // Long words in the added text's 400×200 box, so that they wrap into two lines.
    await page.fill('[data-field="option-text"]', 'WWWWWWW WWWWWWW');
    await page.locator('[data-field="option-text"]').blur();
    // From the box it is added in, (760, 440), to (300, 150).
    await placeElement(page, id, -460, -290);
    const clip = await clipOfElement(id);
    // The playhead into the clip (the play was split earlier: the clip may be over one half).
    await seekVideo(clip.start + 500);
    await page.waitForFunction((target) => {
      const state = window.__ordTestPreview!.snapshot();
      return state.exact && Math.abs(state.time - target) < 200;
    }, clip.start + 500);
    // The box is 400×200 at (300, 150): two centred lines of 48 pixels fill its y 52–148.
    const there = (x: number, y: number) => hoveredAt({ x: 300 + x, y: 150 + y });
    // On the glyphs of each line, and between the two lines.
    expect(await there(200, 76)).toBe(clip.id);
    expect(await there(200, 124)).toBe(clip.id);
    expect(await there(200, 100)).toBe(clip.id);
    // Inside the box but far from the lines: the corners, the sides of the lines, under them.
    expect(await there(6, 6)).not.toBe(clip.id);
    expect(await there(6, 100)).not.toBe(clip.id);
    expect(await there(394, 100)).not.toBe(clip.id);
    expect(await there(200, 190)).not.toBe(clip.id);
  });

  it('picks the faint border of a large picture and not its empty middle', async () => {
    // 4096×4096 is more pixels than the pick mask is read from at once: it is read from a copy
    // the browser halves first. The border is 40 pixels of stripes, one pixel opaque at 16 %
    // and one clear: averaged in the halving a stripe is 8 %, under the pick's threshold, unless
    // the half is drawn twice over itself, as it is.
    const side = 4096;
    const raw = Buffer.alloc(side * (1 + side * 4));
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < 40; x += 2) raw.set([255, 255, 255, 40], y * (1 + side * 4) + 1 + x * 4);
    }
    const big = path.join(launched.tempDir, 'media', 'Big.png');
    const { writeFile } = await import('node:fs/promises');
    const { deflateSync } = await import('node:zlib');
    await writeFile(
      big,
      makePng(side, side, () => [0, 0, 0, 0], { idat: deflateSync(raw) }),
    );
    const id = await addMediaElement(launched, big);
    // Scaled to 400 % about the middle of its 240×240 box: 960×960 over x 480–1440, the border
    // is 9 of its pixels wide.
    await page.fill('[data-field="prop-scale"]', '400');
    await page.keyboard.press('Enter');
    await savedWhen(page, (timeline) =>
      timeline.video.some((track) =>
        track.clips.some(
          (entry) =>
            entry.id === id && entry.kind === 'element' && entry.transform.scale.value === 4,
        ),
      ),
    );
    const clip = await clipOfElement(id);
    await seekVideo(clip.start + 500);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    expect(await hoveredAt({ x: 480 + 4, y: 540 })).toBe(clip.id);
    expect(await hoveredAt({ x: 960, y: 540 })).not.toBe(clip.id);
  });

  it('keeps the name tags of a box at the top of the picture inside the monitor', async () => {
    // The webcam moved up to the picture's top edge: the tag above its box would be above the
    // monitor.
    await page.locator(`[data-clip="${webcam}"]`).click();
    await expect.poll(selected).toEqual([webcam]);
    await page.waitForSelector('[data-field="prop-position-y"]');
    await page.evaluate(() => {
      const input = document.querySelector('[data-field="prop-position-y"]') as HTMLInputElement;
      // The field shows where the box's top edge is: the top of the picture.
      input.value = String(0);
      input.dispatchEvent(new Event('change'));
    });
    // The webcam has keyframes by now: the field's value is the position at the playhead.
    await expect
      .poll(async () => Number(await page.inputValue('[data-field="prop-position-y"]')))
      .toBe(0);
    // The monitor draws the selection again a few times a second: the tag is waited for.
    const inView = async (selector: string): Promise<void> => {
      await expect
        .poll(async () => {
          const view = (await page.locator('.playback-view').boundingBox())!;
          const tag = await page.locator(selector).boundingBox();
          const fits =
            tag !== null &&
            tag.width > 20 &&
            tag.y >= view.y &&
            tag.x >= view.x &&
            tag.x + tag.width <= view.x + view.width;
          return fits ? 'inside' : `${selector} ${JSON.stringify(tag)} in ${JSON.stringify(view)}`;
        })
        .toBe('inside');
    };
    for (const [width, height] of SIZES) {
      await setSize(width, height);
      await inView('[data-studio="selection"] .studio-sel__tag');
      // The hover's tag as well: the pointer on the box, elsewhere than the selection.
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      const at = await onMonitor({ x: MIDDLE.x, y: 40 });
      await page.mouse.move(at.x + 5, at.y + 5);
      await page.mouse.move(at.x, at.y);
      await page.waitForSelector('[data-studio="hover"]:not([hidden])');
      await inView('.studio-hover__tag');
      await shoot('tag-top', width, height);
      await page.locator(`[data-clip="${webcam}"]`).click();
      await expect.poll(selected).toEqual([webcam]);
    }
    await setSize(1600, 900);
    await page.keyboard.press('Control+KeyZ');
    await expect
      .poll(async () => Number(await page.inputValue('[data-field="prop-position-y"]')))
      .not.toBe(0);
  });

  it('shows the loop range in the header', async () => {
    await page.click('[data-studio="loop"]');
    await page.waitForSelector('[data-studio="loop-range"]:not([hidden])');
    expect(await page.textContent('[data-studio="loop-range"]')).toMatch(/^Loop .+ – .+$/);
    await page.click('[data-studio="loop"]');
    await page.waitForSelector('[data-studio="loop-range"]', { state: 'hidden' });
  });
});
