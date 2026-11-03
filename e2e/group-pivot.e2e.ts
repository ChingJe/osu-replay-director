// End-to-end check of a group's pivot in the studio: two text elements are grouped, the group is
// scaled 150 % and turned 20°, and the pivot is changed in the property panel (Auto, Fixed, typed
// X and Y) and by dragging the cross on the monitor. Whatever is done to the pivot, the members
// stay where they are on the picture at the playhead (the group box on the monitor, and the
// centres the saved time line gives them), the cross follows the pointer, one Ctrl+Z takes a
// change back and Esc takes back a drag. An automatic pivot's cross cannot be dragged and says
// how to make it movable. Screenshots at 1920×1080 and 1280×720 go to test-results/e2e (and
// ORD_PIVOT_SHOTS, if set).
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { EditTimeline, Vec2, VideoClip, VideoGroup } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { addElement, openAutoStudio, placeElement, savedLayout } from './studio-elements.ts';
import { savedTimeline, xOfTime } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let first: string;
let second: string;

/** The two elements' boxes (reference pixels), far apart so that the group's centre is between. */
const BOXES = {
  first: { x: 300, y: 250, width: 0, height: 0 },
  second: { x: 1300, y: 650, width: 0, height: 0 },
};

const SIZES = [
  [1920, 1080],
  [1280, 720],
] as const;

const MONITOR = '[data-studio="monitor"]';
const CROSS = '[data-studio="pivot"]';
const GROUP_BOX = '[data-studio="group-box"]';

async function setSize(width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await waitForStableLayout(page, ['.playback-stage canvas', '[data-studio="timeline"]', MONITOR]);
}

async function shoot(name: string, width: number, height: number): Promise<void> {
  const file = `pivot-${name}-${width}x${height}.png`;
  await page.screenshot({ path: path.join(screenshotDir, file) });
  const extra = process.env.ORD_PIVOT_SHOTS;
  if (extra) {
    await mkdir(extra, { recursive: true });
    await copyFile(path.join(screenshotDir, file), path.join(extra, file));
  }
}

/** The page point of the reference point `ref` on the monitor. */
async function onMonitor(ref: { x: number; y: number }): Promise<{ x: number; y: number }> {
  const box = (await page.locator(MONITOR).boundingBox())!;
  const scale = box.width / 1920;
  return { x: box.x + ref.x * scale, y: box.y + ref.y * scale };
}

async function centreOfBox(selector: string): Promise<{ x: number; y: number }> {
  const box = (await page.locator(selector).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function groupOf(): Promise<VideoGroup> {
  const timeline: EditTimeline = await savedTimeline(page);
  const group = timeline.groups.find((entry) => entry.name === 'Group');
  if (group === undefined || group.kind !== 'video') throw new Error('video group expected');
  return group;
}

/** Where the saved time line puts the centres of the two members on the picture. */
async function memberCentres(): Promise<Vec2[]> {
  const { adjust } = await groupOf();
  const boxes = [BOXES.first, BOXES.second];
  const own = boxes.map((box): Vec2 => [box.x + box.width / 2, box.y + box.height / 2]);
  const left = Math.min(...boxes.map((box) => box.x));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const top = Math.min(...boxes.map((box) => box.y));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  const pivot = adjust.pivot ?? [(left + right) / 2, (top + bottom) / 2];
  const scale = adjust.scale.value;
  const turn = (adjust.rotation.value * Math.PI) / 180;
  const [gx, gy] = adjust.position.value;
  return own.map(([x, y]): Vec2 => {
    const dx = x - pivot[0];
    const dy = y - pivot[1];
    return [
      pivot[0] + gx + scale * (Math.cos(turn) * dx - Math.sin(turn) * dy),
      pivot[1] + gy + scale * (Math.sin(turn) * dx + Math.cos(turn) * dy),
    ];
  });
}

function expectSame(a: readonly Vec2[], b: readonly Vec2[]): void {
  for (const [n, centre] of a.entries()) {
    expect(b[n]![0]).toBeCloseTo(centre[0], 6);
    expect(b[n]![1]).toBeCloseTo(centre[1], 6);
  }
}

async function setField(name: string, value: number): Promise<void> {
  await page.fill(`[data-field="${name}"]`, String(value));
  await page.keyboard.press('Enter');
  // The panel is drawn again for the change on the next frame: the next field is entered after.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

const MODE = '[data-segmented="group-pivot-mode"]';

async function chooseMode(mode: 'auto' | 'fixed'): Promise<void> {
  await page.click(`${MODE} [data-value="${mode}"]`);
}

/** Presses on the cross, moves it by (`dx`, `dy`) page pixels with Alt held (no snapping). */
async function dragCross(dx: number, dy: number): Promise<{ x: number; y: number }> {
  const at = await centreOfBox(CROSS);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.move(at.x + dx, at.y + dy, { steps: 8 });
  return { x: at.x + dx, y: at.y + dy };
}

async function release(): Promise<void> {
  await page.mouse.up();
  await page.keyboard.up('Alt');
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  first = await addElement(page, 'text');
  await placeElement(page, first, BOXES.first.x, BOXES.first.y);
  second = await addElement(page, 'text');
  await placeElement(page, second, BOXES.second.x, BOXES.second.y);
  // The size the elements were given.
  const layout = await savedLayout(page);
  for (const [key, id] of [
    ['first', first],
    ['second', second],
  ] as const) {
    const rect = layout.find((entry) => entry.id === id)!.rect!;
    BOXES[key] = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }
  const timeline = await savedTimeline(page);
  const clips = timeline.video.flatMap((track) => track.clips);
  const ids = [first, second].map((element) => {
    const clip = clips.find(
      (entry: VideoClip) => entry.kind === 'element' && entry.elementId === element,
    );
    if (clip === undefined) throw new Error(`No clip of ${element}`);
    return clip.id;
  });
  // The playhead inside both clips.
  const start = Math.max(...ids.map((id) => clips.find((clip) => clip.id === id)!.start));
  const ruler = (await page.locator('[data-lane="ruler"]').boundingBox())!;
  await page.mouse.click(await xOfTime(page, start + 500), ruler.y + ruler.height / 2);
  await page.locator(`[data-clip="${ids[0]}"]`).click();
  await page.locator(`[data-clip="${ids[1]}"]`).click({ modifiers: ['Control'] });
  await page.keyboard.press('Control+KeyG');
  await page.waitForSelector('input.tl-rename');
  await page.keyboard.press('Enter');
  await page.waitForSelector(GROUP_BOX);
  await page.waitForSelector('[data-field="prop-scale"]');
  await setField('prop-scale', 150);
  await setField('prop-rotation', 20);
});

afterAll(async () => {
  await launched?.close();
});

describe('the pivot of a group', () => {
  it('is automatic at first: the panel says so and the cross cannot be dragged', async () => {
    expect(await page.getAttribute(`${MODE} [aria-checked="true"]`, 'data-value')).toBe('auto');
    expect(await page.textContent('.studio-insp')).toContain('The pivot follows the members');
    expect((await groupOf()).adjust.pivot).toBeNull();
    // The cross says how to make it movable.
    expect(await page.getAttribute(CROSS, 'data-tip')).toBe(
      'Set the pivot to Fixed in the panel to move it',
    );
    expect(await page.getAttribute(CROSS, 'data-fixed')).toBe('false');
    const before = await groupOf();
    const at = await centreOfBox(CROSS);
    await page.mouse.move(at.x - 40, at.y - 40);
    await page.mouse.move(at.x, at.y, { steps: 4 });
    await page.waitForSelector('.tooltip.is-open');
    expect(await page.textContent('.tooltip.is-open')).toBe(
      'Set the pivot to Fixed in the panel to move it',
    );
    expect((await groupOf()).adjust.pivot).toEqual(before.adjust.pivot);
    for (const [width, height] of SIZES) {
      await setSize(width, height);
      await page.mouse.move(2, 2);
      await shoot('auto', width, height);
    }
    await setSize(1600, 900);
  });

  it('turns Fixed with the members where they were, and back', async () => {
    const centres = await memberCentres();
    const box = await centreOfBox(GROUP_BOX);
    const auto = await groupOf();
    await chooseMode('fixed');
    await page.waitForSelector('[data-field="group-pivot-x"]');
    const fixed = await groupOf();
    expect(fixed.adjust.pivot).not.toBeNull();
    expect(fixed.adjust.position.value).toEqual(auto.adjust.position.value);
    expectSame(centres, await memberCentres());
    const after = await centreOfBox(GROUP_BOX);
    expect(Math.abs(after.x - box.x)).toBeLessThan(1);
    expect(Math.abs(after.y - box.y)).toBeLessThan(1);
    expect(await page.getAttribute(CROSS, 'data-fixed')).toBe('true');
    // The fields show the pivot.
    expect(Number(await page.inputValue('[data-field="group-pivot-x"]'))).toBeCloseTo(
      fixed.adjust.pivot![0],
      1,
    );
    for (const [width, height] of SIZES) {
      await setSize(width, height);
      await page.mouse.move(2, 2);
      await shoot('fixed', width, height);
    }
    await setSize(1600, 900);
    // Back to Auto in one step, the members still where they were.
    await chooseMode('auto');
    await page.waitForSelector(MODE + ' [aria-checked="true"][data-value="auto"]');
    expect((await groupOf()).adjust.pivot).toBeNull();
    expectSame(centres, await memberCentres());
    const position = (await groupOf()).adjust.position.value;
    expect(position[0]).toBeCloseTo(auto.adjust.position.value[0], 6);
    expect(position[1]).toBeCloseTo(auto.adjust.position.value[1], 6);
    await page.keyboard.press('Control+KeyZ');
    await page.waitForSelector(`${MODE} [aria-checked="true"][data-value="fixed"]`);
    expect((await groupOf()).adjust.pivot).not.toBeNull();
  });

  it('clips the boxes of the monitor to its area: a group box beyond the picture does not cover the bars around it', async () => {
    for (const [width, height] of SIZES) {
      await setSize(width, height);
      const overlay = await page.locator('.studio-overlay').evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return {
          overflow: getComputedStyle(node).overflow,
          x: rect.x,
          y: rect.y,
          w: rect.width,
          h: rect.height,
        };
      });
      const view = (await page.locator('.playback-view').boundingBox())!;
      expect(overlay.overflow).toBe('hidden');
      expect(Math.abs(overlay.x - view.x)).toBeLessThan(1);
      expect(Math.abs(overlay.y - view.y)).toBeLessThan(1);
      expect(Math.abs(overlay.w - view.width)).toBeLessThan(1);
      expect(Math.abs(overlay.h - view.height)).toBeLessThan(1);
      // The group box (scaled 150 % and turned) is larger than the monitor's area here, so that
      // the clipping is what keeps it off the bars above and below.
      const box = (await page.locator(GROUP_BOX).boundingBox())!;
      expect(box.y < view.y || box.y + box.height > view.y + view.height).toBe(true);
      // Its name tag does not go with it: it is inside the monitor's area, and can be read.
      const tag = (await page.locator(`${GROUP_BOX} .studio-sel__tag`).boundingBox())!;
      expect(tag.width).toBeGreaterThan(20);
      expect(tag.x).toBeGreaterThanOrEqual(view.x);
      expect(tag.y).toBeGreaterThanOrEqual(view.y);
      expect(tag.x + tag.width).toBeLessThanOrEqual(view.x + view.width);
      expect(tag.y + tag.height).toBeLessThanOrEqual(view.y + view.height);
    }
    await setSize(1600, 900);
  });

  it('takes a typed X and Y, the members staying, and one Ctrl+Z takes it back', async () => {
    const centres = await memberCentres();
    const before = await groupOf();
    // X typed, then Y by Tab and typing at once, as a user does: the browser selects the whole value on Tab, and
    // the panel drawn again meanwhile must not leave the typed digits after the old value.
    await page.fill('[data-field="group-pivot-x"]', '700');
    await page.keyboard.press('Tab');
    await page.keyboard.type('800');
    await page.keyboard.press('Enter');
    await page.waitForFunction(async () => {
      const stored = JSON.parse(localStorage.getItem('ord.projects') ?? '{}') as {
        projects: [string, { timeline: EditTimeline }][];
      };
      const group = stored.projects
        .at(-1)![1]
        .timeline.groups.find((entry) => entry.name === 'Group') as VideoGroup;
      return group.adjust.pivot?.[0] === 700 && group.adjust.pivot[1] === 800;
    });
    const typed = await groupOf();
    expect(typed.adjust.pivot).toEqual([700, 800]);
    expect(typed.adjust.position.value).not.toEqual(before.adjust.position.value);
    expectSame(centres, await memberCentres());
    // Y was the last step: one Ctrl+Z takes back Y, another X.
    await page.keyboard.press('Control+KeyZ');
    await page.waitForFunction(async () => {
      const stored = JSON.parse(localStorage.getItem('ord.projects') ?? '{}') as {
        projects: [string, { timeline: EditTimeline }][];
      };
      const group = stored.projects
        .at(-1)![1]
        .timeline.groups.find((entry) => entry.name === 'Group') as VideoGroup;
      return group.adjust.pivot?.[1] !== 800;
    });
    expect((await groupOf()).adjust.pivot![0]).toBe(700);
    await page.keyboard.press('Control+KeyZ');
    await expect.poll(async () => (await groupOf()).adjust.pivot![0]).toBe(before.adjust.pivot![0]);
    expect((await groupOf()).adjust.pivot).toEqual(before.adjust.pivot);
    expectSame(centres, await memberCentres());
  });

  it('takes digits typed right after Tab in place of the old value, whenever the panel is drawn again', async () => {
    // Each round commits X and goes on to Y at once: the panel is redrawn for X's change at a
    // different moment among the keys every time, and the digits must replace the old Y.
    for (let k = 0; k < 12; k++) {
      await page.fill('[data-field="group-pivot-x"]', String(600 + k));
      await page.keyboard.press('Tab');
      await page.keyboard.type(String(700 + k));
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await groupOf()).adjust.pivot).toEqual([600 + k, 700 + k]);
    }
  });

  it('keeps the focus of a field entered right after a pivot change that moved its value', async () => {
    // Pivot Y committed by leaving it for Position X, whose value the pivot's change alters (the
    // group's position moves along): the panel drawn again must leave the focus in that field.
    const shown = async (): Promise<string> => page.inputValue('[data-field="prop-position-x"]');
    const before = await shown();
    await page.fill('[data-field="group-pivot-y"]', '777');
    await page.focus('[data-field="prop-position-x"]');
    await expect.poll(shown).not.toBe(before);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    expect(
      await page.evaluate(() => document.activeElement?.getAttribute('data-field') ?? null),
    ).toBe('prop-position-x');
    // Leaves the field, then takes the pivot change back.
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press('Control+KeyZ');
  });

  it('is dragged by its cross: the cross follows the pointer, the members stay, one Ctrl+Z', async () => {
    const centres = await memberCentres();
    const before = await groupOf();
    for (const [width, height] of SIZES) {
      await setSize(width, height);
      const box = await centreOfBox(GROUP_BOX);
      const target = await dragCross(90, 60);
      // While the pointer is down: the cross is under it, the group box has not moved.
      await expect
        .poll(async () => {
          const cross = await centreOfBox(CROSS);
          return Math.hypot(cross.x - target.x, cross.y - target.y);
        })
        .toBeLessThanOrEqual(1);
      const during = await centreOfBox(GROUP_BOX);
      expect(Math.abs(during.x - box.x)).toBeLessThan(1);
      expect(Math.abs(during.y - box.y)).toBeLessThan(1);
      await shoot('drag', width, height);
      await release();
      await expect
        .poll(async () => (await groupOf()).adjust.pivot)
        .not.toEqual(before.adjust.pivot);
      expectSame(centres, await memberCentres());
      const cross = await centreOfBox(CROSS);
      expect(Math.hypot(cross.x - target.x, cross.y - target.y)).toBeLessThanOrEqual(1);
      await page.keyboard.press('Control+KeyZ');
      await expect.poll(async () => (await groupOf()).adjust.pivot).toEqual(before.adjust.pivot);
    }
    await setSize(1600, 900);
  });

  it('takes a drag back with Esc', async () => {
    const before = await groupOf();
    await dragCross(80, 40);
    await expect.poll(async () => (await groupOf()).adjust.pivot).toEqual(before.adjust.pivot);
    // The drag is a preview: the cross has moved, the project not yet.
    await page.keyboard.press('Escape');
    await release();
    expect((await groupOf()).adjust.pivot).toEqual(before.adjust.pivot);
    const at = await centreOfBox(CROSS);
    const expected = await onMonitor({
      x: before.adjust.pivot![0] + before.adjust.position.value[0],
      y: before.adjust.pivot![1] + before.adjust.position.value[1],
    });
    expect(Math.hypot(at.x - expected.x, at.y - expected.y)).toBeLessThanOrEqual(1);
  });

  it('keeps the group box handles above the cross when the cross lies on one', async () => {
    // A smaller group, whose handles are inside the monitor's area.
    await setField('prop-scale', 40);
    await expect.poll(async () => (await groupOf()).adjust.scale.value).toBe(0.4);
    const before = await groupOf();
    const view = (await page.locator('.playback-view').boundingBox())!;
    let found: { x: number; y: number } | null = null;
    for (const name of ['se', 'sw', 'ne', 'nw']) {
      const box = await page.locator(`${GROUP_BOX} [data-handle="${name}"]`).boundingBox();
      if (box === null) continue;
      const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      if (
        at.x > view.x + 5 &&
        at.x < view.x + view.width - 5 &&
        at.y > view.y + 5 &&
        at.y < view.y + view.height - 5
      ) {
        found = at;
        break;
      }
    }
    expect(found).not.toBeNull();
    // Pull the cross onto the handle.
    const cross = await centreOfBox(CROSS);
    await dragCross(found!.x - cross.x, found!.y - cross.y);
    await release();
    await expect.poll(async () => (await groupOf()).adjust.pivot).not.toEqual(before.adjust.pivot);
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.getAttribute('data-handle') ?? null,
      [found!.x, found!.y],
    );
    expect(hit).not.toBeNull();
    await page.keyboard.press('Control+KeyZ');
    await expect.poll(async () => (await groupOf()).adjust.pivot).toEqual(before.adjust.pivot);
    await page.keyboard.press('Control+KeyZ');
    await expect.poll(async () => (await groupOf()).adjust.scale.value).toBe(1.5);
  });

  it('snaps the cross to the centre of the picture, with guides', async () => {
    for (const [width, height] of SIZES) {
      await setSize(width, height);
      const middle = (await page.locator(MONITOR).boundingBox())!;
      const to = { x: middle.x + middle.width / 2, y: middle.y + middle.height / 2 };
      const at = await centreOfBox(CROSS);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      // Four reference pixels short of the centre, the cross jumps onto it and the guides show.
      const near = (4 * middle.width) / 1920;
      await page.mouse.move(to.x + 10 * near, to.y + 5 * near, { steps: 6 });
      await page.mouse.move(to.x + near, to.y + near, { steps: 6 });
      await page.waitForSelector('.studio-guide--x');
      await page.waitForSelector('.studio-guide--y');
      const cross = await centreOfBox(CROSS);
      expect(Math.hypot(cross.x - to.x, cross.y - to.y)).toBeLessThanOrEqual(1);
      const guides = await page
        .locator('.studio-guide--x')
        .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().x));
      expect(Math.min(...guides.map((x) => Math.abs(x - to.x)))).toBeLessThan(1.5);
      await shoot('snap', width, height);
      await page.mouse.up();
      await page.keyboard.press('Control+KeyZ');
    }
    await setSize(1600, 900);
  });

  it('says in the panel that only the playhead frame stays when the scale has keyframes', async () => {
    expect(await page.textContent('.studio-insp')).not.toContain('has keyframes');
    await page.click('[data-prop="scale"] [data-act="prop-key-toggle"]');
    await page.waitForFunction(() =>
      document.querySelector('.studio-insp')?.textContent?.includes('has keyframes'),
    );
    expect(await page.textContent('.studio-insp')).toContain(
      'keeps only the frame at the playhead as it is',
    );
  });
});
