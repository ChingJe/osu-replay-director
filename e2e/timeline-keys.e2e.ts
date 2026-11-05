// End-to-end check of the keyframe rows of the studio's timeline on a synthetic map played by
// Auto: a clip's property rows (add at the playhead, add by double-click, drag along the frame
// grid as one step, the curve editor's presets, handles and numbers, delete), and a group's
// adjustment rows (its keyframes are in video time and do not go with the group's unit).
// Screenshots go to test-results/e2e (and ORD_TIMELINE_SHOTS, when set).
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Animated, EditTimeline, Keyframe } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { openAutoStudio } from './studio-elements.ts';
import { dragTo, rulerBox, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

async function shot(name: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-stage canvas', '[data-studio="timeline"]']);
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
  const extra = process.env.ORD_TIMELINE_SHOTS;
  if (extra) {
    await mkdir(extra, { recursive: true });
    await page.screenshot({ path: path.join(extra, `${name}.png`) });
  }
}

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
    await page.click('[data-track="main"] [data-act="keys"]');
    for (const property of ['position', 'scale', 'rotation', 'opacity', 'crop']) {
      await page.waitForSelector(
        `[data-row="keys"][data-key-of="main"][data-key-prop="${property}"]`,
      );
    }
    // The playhead goes to a fixed place on the gameplay clip, half a second in (where the Auto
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
      (t) => keysOf(clipKeys(t, 'gameplay-1', 'opacity')).length === 1,
    );
    const key = keysOf(clipKeys(timeline, 'gameplay-1', 'opacity'))[0]!;
    // Where the playhead is on the clip: about 500 ms in (a pixel is about 20 ms here).
    expect(key.at).toBeGreaterThan(400);
    expect(key.at).toBeLessThan(600);
    // The value the property had there (a card is opaque), and a linear curve.
    expect(key.value).toBe(1);
    expect(key.curve).toEqual([0, 0, 1, 1]);
    expect(await toggle.getAttribute('aria-pressed')).toBe('true');
    expect(await page.locator('.tl-key').count()).toBe(1);
    // A keyframe is selected: its curve is shown.
    await page.waitForSelector('[data-studio="curve-editor"]:not([hidden])');
    await shot('keys-rows-open');
  });

  it('adds a keyframe with a double-click on the row, on the frame grid', async () => {
    const lane = page.locator('[data-row="keys"][data-key-prop="opacity"] [data-lane-keys]');
    const box = (await lane.boundingBox())!;
    const x = await xOfTime(page, 12_000);
    await page.mouse.dblclick(x + 1, box.y + box.height / 2);
    const timeline = await savedWhen(
      page,
      (t) => keysOf(clipKeys(t, 'gameplay-1', 'opacity')).length === 2,
    );
    const keys = keysOf(clipKeys(timeline, 'gameplay-1', 'opacity'));
    expect(keys[1]!.at).toBeGreaterThan(1900);
    expect(keys[1]!.at).toBeLessThan(2100);
    expect(Math.abs(keys[1]!.at / FRAME - Math.round(keys[1]!.at / FRAME))).toBeLessThan(1e-6);
  });

  it('drags a keyframe along the frame grid as one step, and Ctrl+Z puts it back', async () => {
    const before = keysOf(clipKeys(await savedTimeline(page), 'gameplay-1', 'opacity'))[1]!;
    const keyNode = page.locator('.tl-key[data-key-prop="opacity"]').nth(1);
    const box = (await keyNode.boundingBox())!;
    const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
    await dragTo(
      page,
      box.x + box.width / 2,
      box.y + box.height / 2,
      box.x + box.width / 2 + 600 * px,
    );
    const after = await savedWhen(
      page,
      (t) => keysOf(clipKeys(t, 'gameplay-1', 'opacity'))[1]!.at !== before.at,
    );
    const moved = keysOf(clipKeys(after, 'gameplay-1', 'opacity'))[1]!;
    expect(moved.at).toBeGreaterThan(before.at + 400);
    expect(moved.at).toBeLessThan(before.at + 800);
    expect(Math.abs(moved.at / FRAME - Math.round(moved.at / FRAME))).toBeLessThan(1e-6);
    // One drag, one step.
    await page.keyboard.press('Control+KeyZ');
    const undone = await savedWhen(
      page,
      (t) => keysOf(clipKeys(t, 'gameplay-1', 'opacity'))[1]!.at === before.at,
    );
    expect(keysOf(clipKeys(undone, 'gameplay-1', 'opacity'))).toHaveLength(2);
  });

  it('refuses to drop a keyframe on the frame of another and keeps the last place', async () => {
    const keyNode = page.locator('.tl-key[data-key-prop="opacity"]').nth(1);
    const box = (await keyNode.boundingBox())!;
    const other = (await page.locator('.tl-key[data-key-prop="opacity"]').nth(0).boundingBox())!;
    const before = keysOf(clipKeys(await savedTimeline(page), 'gameplay-1', 'opacity'));
    // One jump onto the other key: the places in between would each be accepted (the last of
    // them left the two diamonds overlapping, which the next tests cannot click).
    await dragTo(page, box.x + box.width / 2, box.y + box.height / 2, other.x + other.width / 2, 1);
    const after = keysOf(clipKeys(await savedTimeline(page), 'gameplay-1', 'opacity'));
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
          JSON.stringify(keysOf(clipKeys(t, 'gameplay-1', 'opacity'))[0]!.curve) ===
          JSON.stringify(curve),
      );
      expect(keysOf(clipKeys(timeline, 'gameplay-1', 'opacity'))[0]!.curve).toEqual(curve);
      expect(await page.getAttribute(`[data-curve-preset="${id}"]`, 'aria-pressed')).toBe('true');
      expect(await shapeOf()).toContain('tl-key--ease');
    }
    await page.click('[data-curve-preset="hold"]');
    await savedWhen(page, (t) => keysOf(clipKeys(t, 'gameplay-1', 'opacity'))[0]!.curve === 'hold');
    expect(await shapeOf()).toContain('tl-key--hold');
    // The numbers are off for hold.
    expect(await page.locator('[data-curve-field="0"]').isDisabled()).toBe(true);
    await page.click('[data-curve-preset="easeInOut"]');
    await shot('keys-curve-editor');
  });

  it('drags a handle of the curve as one step, and types the four numbers', async () => {
    const handle = page.locator('[data-curve-handle="0"]');
    const box = (await handle.boundingBox())!;
    const plot = (await page.locator('[data-curve="plot"]').boundingBox())!;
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
        JSON.stringify(keysOf(clipKeys(t, 'gameplay-1', 'opacity'))[0]!.curve) !==
        JSON.stringify([0.65, 0, 0.35, 1]),
    );
    const curve = keysOf(clipKeys(timeline, 'gameplay-1', 'opacity'))[0]!.curve as number[];
    expect(curve[0]).toBeGreaterThan(0.65);
    expect(curve[1]).toBeGreaterThan(0);
    expect(curve[2]).toBe(0.35);
    expect(curve[3]).toBe(1);
    expect(await page.getAttribute('[data-curve-preset="easeInOut"]', 'aria-pressed')).toBe(
      'false',
    );
    // A custom curve is still a rounded diamond; one undo takes the whole drag back.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(
      page,
      (t) =>
        JSON.stringify(keysOf(clipKeys(t, 'gameplay-1', 'opacity'))[0]!.curve) ===
        JSON.stringify([0.65, 0, 0.35, 1]),
    );
    // Type x2 and y2.
    const x2 = page.locator('[data-curve-field="2"]');
    await x2.fill('0.5');
    await x2.press('Enter');
    await x2.blur();
    const typed = await savedWhen(
      page,
      (t) => (keysOf(clipKeys(t, 'gameplay-1', 'opacity'))[0]!.curve as number[])[2] === 0.5,
    );
    expect(keysOf(clipKeys(typed, 'gameplay-1', 'opacity'))[0]!.curve).toEqual([0.65, 0, 0.5, 1]);
    const y2 = page.locator('[data-curve-field="3"]');
    await y2.fill('3');
    await y2.press('Enter');
    await y2.blur();
    // Past the limit: kept within it.
    await savedWhen(
      page,
      (t) => (keysOf(clipKeys(t, 'gameplay-1', 'opacity'))[0]!.curve as number[])[3] === 1.5,
    );
  });

  it('deletes the selected keyframe with Delete, the last one leaves its value', async () => {
    await page.locator('.tl-key[data-key-prop="opacity"]').nth(0).click();
    await page.keyboard.press('Delete');
    await savedWhen(page, (t) => keysOf(clipKeys(t, 'gameplay-1', 'opacity')).length === 1);
    expect(await page.locator('.tl-key[data-key-prop="opacity"]').count()).toBe(1);
    // The last key: it has no curve.
    await page.locator('.tl-key[data-key-prop="opacity"]').nth(0).click();
    expect(await page.locator('[data-curve-preset="linear"]').isDisabled()).toBe(true);
    await page.keyboard.press('Delete');
    const timeline = await savedWhen(
      page,
      (t) => keysOf(clipKeys(t, 'gameplay-1', 'opacity')).length === 0,
    );
    expect(clipKeys(timeline, 'gameplay-1', 'opacity').value).toBe(1);
    await page.waitForSelector('[data-studio="curve-editor"]', { state: 'hidden' });
  });

  it('jumps the playhead between keyframes with the header buttons', async () => {
    const lane = page.locator('[data-row="keys"][data-key-prop="scale"] [data-lane-keys]');
    const box = (await lane.boundingBox())!;
    for (const ms of [11_000, 13_000]) {
      await page.mouse.dblclick(await xOfTime(page, ms), box.y + box.height / 2);
    }
    await savedWhen(page, (t) => keysOf(clipKeys(t, 'gameplay-1', 'scale')).length === 2);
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

describe('the keyframe rows of a group', () => {
  it('adds a keyframe of a group’s adjustment, in video time, and the unit moves without it', async () => {
    const timeline = await savedTimeline(page);
    const group = timeline.groups.find((entry) => entry.kind === 'video' && entry.collapsed)!;
    // Show the adjustment rows (the group is collapsed: its row and its keys stay).
    await page.click(`[data-group-head="${group.id}"] [data-act="keys"]`);
    await page.waitForSelector(
      `[data-row="keys"][data-key-of="${group.id}"][data-key-prop="opacity"]`,
    );
    const lane = page.locator(
      `[data-row="keys"][data-key-of="${group.id}"][data-key-prop="opacity"] [data-lane-keys]`,
    );
    await lane.scrollIntoViewIfNeeded();
    const box = (await lane.boundingBox())!;
    // The video times 13 s and 14 s are inside the unit of the group (the play starts at 10 s).
    await page.mouse.dblclick(await xOfTime(page, 12_000), box.y + box.height / 2);
    const added = await savedWhen(page, (t) => {
      const adjust = t.groups.find((entry) => entry.id === group.id)!.adjust as {
        opacity: Animated<number>;
      };
      return adjust.opacity.keys.length === 1;
    });
    const key = (
      added.groups.find((entry) => entry.id === group.id)!.adjust as {
        opacity: Animated<number>;
      }
    ).opacity.keys[0]!;
    // In video time: not relative to a clip.
    expect(Math.abs(key.at - 12_000)).toBeLessThan(FRAME);
    expect(key.value).toBe(1);
    await shot('keys-group-adjust');
    // Close the property rows: the one thin row of the group's keys stays.
    await page.click(`[data-group-head="${group.id}"] [data-act="keys"]`);
    await page.waitForSelector(`[data-row="keys"][data-key-of="${group.id}"][data-key-prop=""]`);
    expect(await page.locator(`[data-row="keys"][data-key-of="${group.id}"]`).count()).toBe(1);
    // Move the group's unit: its clips go, the keyframe stays where it is in video time.
    const members = timeline.video.filter((track) => track.group === group.id);
    const before = members.flatMap((track) => track.clips.map((entry) => entry.start));
    const unit = page.locator(`[data-lane-group="${group.id}"] .tl-unit`).first();
    await unit.scrollIntoViewIfNeeded();
    const unitBox = (await unit.boundingBox())!;
    await dragTo(
      page,
      unitBox.x + unitBox.width / 2,
      unitBox.y + unitBox.height / 2,
      unitBox.x + unitBox.width / 2 + 40,
    );
    const moved = await savedWhen(page, (t) => {
      const starts = t.video
        .filter((track) => track.group === group.id)
        .flatMap((track) => track.clips.map((entry) => entry.start));
      return starts.some((start, i) => start !== before[i]);
    });
    const after = (
      moved.groups.find((entry) => entry.id === group.id)!.adjust as {
        opacity: Animated<number>;
      }
    ).opacity.keys[0]!;
    expect(after.at).toBe(key.at);
    await page.keyboard.press('Control+KeyZ');
  });

  it('moves a group key by dragging its thin-row diamond and deletes it with Delete', async () => {
    const timeline = await savedTimeline(page);
    const group = timeline.groups.find((entry) => entry.kind === 'video' && entry.collapsed)!;
    const diamond = page.locator(`[data-row="keys"][data-key-of="${group.id}"] .tl-key`).first();
    const box = (await diamond.boundingBox())!;
    const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
    const read = (t: EditTimeline) =>
      (t.groups.find((entry) => entry.id === group.id)!.adjust as { opacity: Animated<number> })
        .opacity.keys;
    const was = read(timeline)[0]!.at;
    await dragTo(
      page,
      box.x + box.width / 2,
      box.y + box.height / 2,
      box.x + box.width / 2 + 500 * px,
    );
    const moved = await savedWhen(page, (t) => read(t)[0]!.at !== was);
    expect(read(moved)[0]!.at).toBeGreaterThan(was + 300);
    await page.keyboard.press('Delete');
    const gone = await savedWhen(page, (t) => read(t).length === 0);
    expect(
      (gone.groups.find((entry) => entry.id === group.id)!.adjust as { opacity: Animated<number> })
        .opacity.value,
    ).toBe(1);
    // No keyframes left: no thin row.
    expect(await page.locator(`[data-row="keys"][data-key-of="${group.id}"]`).count()).toBe(0);
  });
});

describe('the track list with keyframe rows open', () => {
  it('dims a dragged track’s keyframe rows with it and puts the insertion line under the rows of what is above', async () => {
    if ((await page.locator('[data-row="keys"][data-key-of="main"]').count()) === 0) {
      await page.click('[data-track="main"] [data-act="keys"]');
    }
    await page.waitForSelector('[data-row="keys"][data-key-of="main"][data-key-prop="crop"]');
    // Dragging the track: its five keyframe rows dim with it.
    const grip = (await page.locator('[data-track="main"] [data-grip="track"]').boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, grip.y - 30, { steps: 6 });
    expect(
      await page.locator('[data-row="keys"][data-key-of="main"][data-dragging="true"]').count(),
    ).toBe(5);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    // Dragging a group below the track: the line goes under the track's last keyframe row.
    const timeline = await savedTimeline(page);
    const group = timeline.groups.find((entry) => entry.kind === 'video')!;
    const groupGrip = (await page
      .locator(`[data-group-head="${group.id}"] [data-grip="group"]`)
      .boundingBox())!;
    const crop = (await page
      .locator('[data-row="keys"][data-key-of="main"][data-key-prop="crop"]')
      .boundingBox())!;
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
