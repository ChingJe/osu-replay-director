// End-to-end check of the keyframe rows of the studio's timeline on a synthetic map played by
// Auto: a clip's property rows (add at the playhead, add by double-click, drag along the frame
// grid as one step, the curve editor's presets, handles and numbers, delete).
// Screenshots go to test-results/e2e.
import type { Animated, EditTimeline, Keyframe } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';
import { dragTo, rulerBox, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';
import { saveShot } from './shots.ts';
import { settledBox, stillBox } from './layout.ts';

let launched: LaunchedApp;
let page: Page;

const shot = (name: string): Promise<unknown> =>
  saveShot(page, name, { stable: ['.playback-stage canvas', '[data-studio="timeline"]'] });

const FRAME = 1000 / 60;

/** A clip's animated property in the saved time line. */
function clipKeys(timeline: EditTimeline, clip: string, property: string): Animated<unknown> {
  for (const track of timeline.video) {
    for (const entry of track.clips) {
      if (entry.id === clip && 'transform' in entry) {
        return (entry.transform as unknown as Record<string, Animated<unknown>>)[property]!;
      }
    }
  }
  throw new Error(`No clip ${clip}`);
}

const keysOf = (animated: Animated<unknown>): Keyframe<unknown>[] => animated.keys;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1500 });
  await page.click('[data-studio="fit"]');
});

afterAll(async () => {
  await launched?.close();
});

describe('the keyframe rows of a clip', () => {
  it('opens the five property rows under a track and adds a keyframe at the playhead', async () => {
    await page.click('[data-track="playfield"] [data-act="keys"]');
    for (const property of ['position', 'scale', 'rotation', 'opacity', 'crop']) {
      await page.waitForSelector(
        `[data-row="keys"][data-key-of="playfield"][data-key-prop="${property}"]`,
      );
    }
    // The playhead goes to a fixed place on the playfield clip, half a second in (where the Auto
    // play left it depends on timing: a key within a few pixels of the clip's start would be
    // snapped onto the start when another key is dragged onto it, in a few tests below).
    await page.mouse.click(await xOfTime(page, 10_500), (await rulerBox(page)).y + 8);
    const toggle = page.locator(
      '[data-row="keys"][data-key-prop="opacity"] [data-act="key-toggle"]',
    );
    expect(await toggle.isEnabled()).toBe(true);
    expect(await toggle.getAttribute('aria-pressed')).toBe('false');
    await toggle.click();
    const timeline = await savedWhen(
      page,
      (t) => keysOf(clipKeys(t, 'playfield-1', 'opacity')).length === 1,
    );
    const key = keysOf(clipKeys(timeline, 'playfield-1', 'opacity'))[0]!;
    // Where the playhead is on the clip: about 500 ms in (a pixel is about 20 ms here).
    expect(key.at).toBeGreaterThan(400);
    expect(key.at).toBeLessThan(600);
    // The value the property had there (a card is opaque), and a linear curve.
    expect(key.value).toBe(1);
    expect(key.curve).toEqual([0, 0, 1, 1]);
    // The panel redraws a moment after the save: wait for it instead of reading it once.
    await expect.poll(() => toggle.getAttribute('aria-pressed')).toBe('true');
    expect(await page.locator('.tl-key').count()).toBe(1);
    // A keyframe is selected: its curve is shown.
    await page.waitForSelector('[data-studio="curve-editor"]:not([hidden])');
    await shot('keys-rows-open');
  });

  it('adds a keyframe with a double-click on the row, on the frame grid', async () => {
    const lane = page.locator('[data-row="keys"][data-key-prop="opacity"] [data-lane-keys]');
    const box = await stillBox(lane);
    const x = await xOfTime(page, 12_000);
    await page.mouse.dblclick(x + 1, box.y + box.height / 2);
    const timeline = await savedWhen(
      page,
      (t) => keysOf(clipKeys(t, 'playfield-1', 'opacity')).length === 2,
    );
    const keys = keysOf(clipKeys(timeline, 'playfield-1', 'opacity'));
    expect(keys[1]!.at).toBeGreaterThan(1900);
    expect(keys[1]!.at).toBeLessThan(2100);
    expect(Math.abs(keys[1]!.at / FRAME - Math.round(keys[1]!.at / FRAME))).toBeLessThan(1e-6);
  });

  it('drags a keyframe along the frame grid as one step, and Ctrl+Z puts it back', async () => {
    const before = keysOf(clipKeys(await savedTimeline(page), 'playfield-1', 'opacity'))[1]!;
    const keyNode = page.locator('.tl-key[data-key-prop="opacity"]').nth(1);
    const box = await stillBox(keyNode);
    const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
    await dragTo(
      page,
      box.x + box.width / 2,
      box.y + box.height / 2,
      box.x + box.width / 2 + 600 * px,
    );
    const after = await savedWhen(
      page,
      (t) => keysOf(clipKeys(t, 'playfield-1', 'opacity'))[1]!.at !== before.at,
    );
    const moved = keysOf(clipKeys(after, 'playfield-1', 'opacity'))[1]!;
    expect(moved.at).toBeGreaterThan(before.at + 400);
    expect(moved.at).toBeLessThan(before.at + 800);
    expect(Math.abs(moved.at / FRAME - Math.round(moved.at / FRAME))).toBeLessThan(1e-6);
    // One drag, one step.
    await page.keyboard.press('Control+KeyZ');
    const undone = await savedWhen(
      page,
      (t) => keysOf(clipKeys(t, 'playfield-1', 'opacity'))[1]!.at === before.at,
    );
    expect(keysOf(clipKeys(undone, 'playfield-1', 'opacity'))).toHaveLength(2);
  });

  it('refuses to drop a keyframe on the frame of another and keeps the last place', async () => {
    const keyNode = page.locator('.tl-key[data-key-prop="opacity"]').nth(1);
    const box = await stillBox(keyNode);
    const other = await stillBox(page.locator('.tl-key[data-key-prop="opacity"]').nth(0));
    const before = keysOf(clipKeys(await savedTimeline(page), 'playfield-1', 'opacity'));
    // One jump onto the other key: the places in between would each be accepted (the last of
    // them left the two diamonds overlapping, which the next tests cannot click).
    await dragTo(page, box.x + box.width / 2, box.y + box.height / 2, other.x + other.width / 2, 1);
    const after = keysOf(clipKeys(await savedTimeline(page), 'playfield-1', 'opacity'));
    // Not on the first one's frame: the two stay different, and each where it was.
    expect(new Set(after.map((key) => key.at)).size).toBe(2);
    expect(after.map((key) => key.at)).toEqual(before.map((key) => key.at));
  });

  it('shows the curve editor for the selected keyframe and sets the presets', async () => {
    await page.locator('.tl-key[data-key-prop="opacity"]').nth(0).click();
    await page.waitForSelector('[data-studio="curve-editor"]:not([hidden])');
    const shapeOf = () =>
      page.locator('.tl-key[data-key-prop="opacity"]').nth(0).getAttribute('class');
    expect(await shapeOf()).toContain('tl-key--linear');
    const presets = {
      easeIn: [0.32, 0, 0.67, 0],
      easeOut: [0.33, 1, 0.68, 1],
      easeInOut: [0.65, 0, 0.35, 1],
    } as const;
    for (const [id, curve] of Object.entries(presets)) {
      await page.click(`[data-curve-preset="${id}"]`);
      const timeline = await savedWhen(
        page,
        (t) =>
          JSON.stringify(keysOf(clipKeys(t, 'playfield-1', 'opacity'))[0]!.curve) ===
          JSON.stringify(curve),
      );
      expect(keysOf(clipKeys(timeline, 'playfield-1', 'opacity'))[0]!.curve).toEqual(curve);
      await expect
        .poll(() => page.getAttribute(`[data-curve-preset="${id}"]`, 'aria-pressed'))
        .toBe('true');
      await expect.poll(shapeOf).toContain('tl-key--ease');
    }
    await page.click('[data-curve-preset="hold"]');
    await savedWhen(
      page,
      (t) => keysOf(clipKeys(t, 'playfield-1', 'opacity'))[0]!.curve === 'hold',
    );
    await expect.poll(shapeOf).toContain('tl-key--hold');
    // The numbers are off for hold.
    expect(await page.locator('[data-curve-field="0"]').isDisabled()).toBe(true);
    await page.click('[data-curve-preset="easeInOut"]');
    // The next test drags from this curve: it must be shown and saved before this one ends.
    await savedWhen(
      page,
      (t) =>
        JSON.stringify(keysOf(clipKeys(t, 'playfield-1', 'opacity'))[0]!.curve) ===
        JSON.stringify([0.65, 0, 0.35, 1]),
    );
    await expect
      .poll(() => page.getAttribute('[data-curve-preset="easeInOut"]', 'aria-pressed'))
      .toBe('true');
    await shot('keys-curve-editor');
  });

  it('drags a handle of the curve as one step, and types the four numbers', async () => {
    const handle = page.locator('[data-curve-handle="0"]');
    // The editor is in the scrolling panel: its lower part may be out of view, and the mouse does not scroll.
    const box = await settledBox(handle);
    const plot = await stillBox(page.locator('[data-curve="plot"]'));
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // Right by a quarter of the plot (x +0.25 within 0–1), up a bit.
    await page.mouse.move(box.x + box.width / 2 + plot.width * 0.125, box.y + box.height / 2 - 12, {
      steps: 6,
    });
    await page.mouse.up();
    const timeline = await savedWhen(
      page,
      (t) =>
        JSON.stringify(keysOf(clipKeys(t, 'playfield-1', 'opacity'))[0]!.curve) !==
        JSON.stringify([0.65, 0, 0.35, 1]),
    );
    const curve = keysOf(clipKeys(timeline, 'playfield-1', 'opacity'))[0]!.curve as number[];
    expect(curve[0]).toBeGreaterThan(0.65);
    expect(curve[1]).toBeGreaterThan(0);
    expect(curve[2]).toBe(0.35);
    expect(curve[3]).toBe(1);
    await expect
      .poll(() => page.getAttribute('[data-curve-preset="easeInOut"]', 'aria-pressed'))
      .toBe('false');
    // A custom curve is still a rounded diamond; one undo takes the whole drag back.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(
      page,
      (t) =>
        JSON.stringify(keysOf(clipKeys(t, 'playfield-1', 'opacity'))[0]!.curve) ===
        JSON.stringify([0.65, 0, 0.35, 1]),
    );
    // Type x2 and y2.
    const x2 = page.locator('[data-curve-field="2"]');
    await x2.fill('0.5');
    await x2.press('Enter');
    await x2.blur();
    const typed = await savedWhen(
      page,
      (t) => (keysOf(clipKeys(t, 'playfield-1', 'opacity'))[0]!.curve as number[])[2] === 0.5,
    );
    expect(keysOf(clipKeys(typed, 'playfield-1', 'opacity'))[0]!.curve).toEqual([0.65, 0, 0.5, 1]);
    const y2 = page.locator('[data-curve-field="3"]');
    await y2.fill('3');
    await y2.press('Enter');
    await y2.blur();
    // Past the limit: kept within it.
    await savedWhen(
      page,
      (t) => (keysOf(clipKeys(t, 'playfield-1', 'opacity'))[0]!.curve as number[])[3] === 1.5,
    );
  });

  it('deletes the selected keyframe with Delete, the last one leaves its value', async () => {
    await page.locator('.tl-key[data-key-prop="opacity"]').nth(0).click();
    await page.keyboard.press('Delete');
    await savedWhen(page, (t) => keysOf(clipKeys(t, 'playfield-1', 'opacity')).length === 1);
    expect(await page.locator('.tl-key[data-key-prop="opacity"]').count()).toBe(1);
    // The last key: it has no curve.
    await page.locator('.tl-key[data-key-prop="opacity"]').nth(0).click();
    expect(await page.locator('[data-curve-preset="linear"]').isDisabled()).toBe(true);
    await page.keyboard.press('Delete');
    const timeline = await savedWhen(
      page,
      (t) => keysOf(clipKeys(t, 'playfield-1', 'opacity')).length === 0,
    );
    expect(clipKeys(timeline, 'playfield-1', 'opacity').value).toBe(1);
    await page.waitForSelector('[data-studio="curve-editor"]', { state: 'hidden' });
  });

  it('jumps the playhead between keyframes with the header buttons', async () => {
    const lane = page.locator('[data-row="keys"][data-key-prop="scale"] [data-lane-keys]');
    const box = await stillBox(lane);
    for (const ms of [11_000, 13_000]) {
      await page.mouse.dblclick(await xOfTime(page, ms), box.y + box.height / 2);
    }
    await savedWhen(page, (t) => keysOf(clipKeys(t, 'playfield-1', 'scale')).length === 2);
    const next = page.locator('[data-row="keys"][data-key-prop="scale"] [data-act="key-next"]');
    const prev = page.locator('[data-row="keys"][data-key-prop="scale"] [data-act="key-prev"]');
    await page.mouse.click(await xOfTime(page, 10_100), (await rulerBox(page)).y + 8);
    await next.click();
    const playhead = async () => (await page.locator('.tl-playhead').boundingBox())!.x;
    const first = await playhead();
    expect(Math.abs(first - (await xOfTime(page, 11_000)))).toBeLessThan(4);
    await next.click();
    expect(Math.abs((await playhead()) - (await xOfTime(page, 13_000)))).toBeLessThan(4);
    await prev.click();
    expect(Math.abs((await playhead()) - first)).toBeLessThan(4);
    for (let i = 0; i < 2; i++) await page.keyboard.press('Control+KeyZ');
  });
});

describe('the track list with keyframe rows open', () => {
  it('dims a dragged track’s keyframe rows with it and puts the insertion line under the rows of what is above', async () => {
    if ((await page.locator('[data-row="keys"][data-key-of="playfield"]').count()) === 0) {
      await page.click('[data-track="playfield"] [data-act="keys"]');
    }
    await page.waitForSelector('[data-row="keys"][data-key-of="playfield"][data-key-prop="crop"]');
    // Dragging the track: its five keyframe rows dim with it.
    const grip = await stillBox(page.locator('[data-track="playfield"] [data-grip="track"]'));
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, grip.y - 30, { steps: 6 });
    expect(
      await page
        .locator('[data-row="keys"][data-key-of="playfield"][data-dragging="true"]')
        .count(),
    ).toBe(5);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    // Dragging a group below the track: the line goes under the track's last keyframe row.
    const timeline = await savedTimeline(page);
    const group = timeline.groups.find((entry) => entry.kind === 'video')!;
    const groupGrip = await stillBox(
      page.locator(`[data-group-head="${group.id}"] [data-grip="group"]`),
    );
    const crop = await stillBox(
      page.locator('[data-row="keys"][data-key-of="playfield"][data-key-prop="crop"]'),
    );
    await page.mouse.move(groupGrip.x + groupGrip.width / 2, groupGrip.y + groupGrip.height / 2);
    await page.mouse.down();
    await page.mouse.move(groupGrip.x + 120, crop.y + crop.height / 2, { steps: 8 });
    await page.waitForFunction(() => document.querySelector('.tl-dropline:not([hidden])') !== null);
    const line = (await page.locator('.tl-dropline').boundingBox())!;
    expect(Math.abs(line.y - (crop.y + crop.height))).toBeLessThan(3);
    await shot('keys-reorder-open');
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });
});
