// End-to-end check of the monitor's zoom and pan on a synthetic map played by Auto: the menu in
// the header (Fit, 50, 100, 200, 400 %), Ctrl+wheel about the pointer, panning with the middle
// button and with Space (a Space that did not pan still plays and pauses), Shift+Z back to Fit,
// a clip dragged at 200 % moving by exactly what the pointer moved in the picture's own pixels,
// and the note that a playing picture is of lower resolution once it is zoomed past 100 %.
// Screenshots at 1920×1080 and 1280×720 go to test-results/e2e.
import type { VideoClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { stillBox, waitForStableLayout } from './layout.ts';
import { openAutoStudio } from './studio-elements.ts';
import { savedTimeline } from './timeline-parts.ts';
import { saveShot } from './shots.ts';
import { quietFor } from './timing.ts';

/** How long the page is watched for something that must not happen (a longer time is only safer). */
const QUIET_MS = 300;

let launched: LaunchedApp;
let page: Page;

const CANVAS = '.preview-canvas';
const FRAME = '[data-studio="monitor"]';
const MENU = '[data-select="monitor-zoom"]';

const canvasBox = async () => (await page.locator(`${CANVAS}:visible`).first().boundingBox())!;
const stageBox = async () => (await page.locator('.playback-stage').boundingBox())!;

async function shot(name: string): Promise<void> {
  await waitForStableLayout(page, [CANVAS, '[data-studio="timeline"]']);
  await saveShot(page, name);
}

/** Chooses `label` in the zoom menu. */
async function choose(label: string): Promise<void> {
  await page.click(`${MENU} .select__btn`);
  await page.click(`${MENU} .menu__item:has-text("${label}")`);
}

/** Turns the wheel by `deltaY` with Ctrl held at (`x`, `y`). */
async function ctrlWheel(x: number, y: number, deltaY: number): Promise<void> {
  await page.mouse.move(x, y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, deltaY);
  await page.keyboard.up('Control');
}

const menuText = async () => (await page.locator(`${MENU} .select__btn`).innerText()).trim();
const playing = () => page.evaluate(() => window.__ordTestPreview!.snapshot().playing);

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await waitForStableLayout(page, [CANVAS, '[data-studio="timeline"]']);
});

afterAll(async () => {
  await launched?.close();
});

describe('the monitor zoom', () => {
  it('starts at Fit, named with the zoom it comes to, and the monitor’s layer is on the picture', async () => {
    expect(await menuText()).toMatch(/^Fit \d+(\.\d)?%$/);
    const canvas = await canvasBox();
    const layer = await stillBox(page.locator(FRAME));
    expect(layer.x).toBeCloseTo(canvas.x, 0);
    expect(layer.width).toBeCloseTo(canvas.width, 0);
    await shot('monitor-zoom-fit');
  });

  it('shows the video pixel for pixel at 100 %, and four times at 400 %', async () => {
    await choose('100%');
    expect(await menuText()).toBe('100%');
    await expect.poll(async () => (await canvasBox()).width).toBeCloseTo(1920, 0);
    // The layer follows the picture, past the edges of the area.
    const layer = await stillBox(page.locator(FRAME));
    expect(layer.width).toBeCloseTo(1920, 0);
    await choose('400%');
    await expect.poll(async () => (await canvasBox()).width).toBeCloseTo(7680, 0);
    await choose('50%');
    await expect.poll(async () => (await canvasBox()).width).toBeCloseTo(960, 0);
    await choose('Fit');
    await expect.poll(async () => (await canvasBox()).width).toBeLessThan(1900);
  });

  it('zooms with Ctrl+wheel about the pointer: the point under it stays', async () => {
    const before = await canvasBox();
    const x = before.x + before.width * 0.75;
    const y = before.y + before.height * 0.25;
    await ctrlWheel(x, y, -300);
    await expect.poll(async () => (await canvasBox()).width).toBeGreaterThan(before.width * 1.5);
    const after = await canvasBox();
    expect((x - after.x) / after.width).toBeCloseTo(0.75, 2);
    expect((y - after.y) / after.height).toBeCloseTo(0.25, 2);
    // Out again: it stops at Fit, then goes on below it only with another turn.
    await ctrlWheel(x, y, 2000);
    await expect.poll(async () => (await canvasBox()).width).toBeCloseTo(before.width, 0);
    expect(await menuText()).toMatch(/^Fit /);
  });

  it('pans with the middle button, and cannot pull the picture off its edge', async () => {
    await choose('200%');
    const stage = await stageBox();
    const start = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 };
    const before = await canvasBox();
    await page.mouse.move(start.x, start.y);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(start.x - 120, start.y - 40, { steps: 6 });
    await page.mouse.up({ button: 'middle' });
    const after = await canvasBox();
    expect(after.x - before.x).toBeCloseTo(-120, 0);
    expect(after.y - before.y).toBeCloseTo(-40, 0);
    // Pulled a long way: the picture's right edge stops at the area's.
    await page.mouse.move(start.x, start.y);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(start.x - 5000, start.y, { steps: 4 });
    await page.mouse.up({ button: 'middle' });
    const far = await canvasBox();
    expect(far.x + far.width).toBeCloseTo(stage.x + stage.width, 0);
  });

  it('pans with Space and a drag, and Space alone still plays and pauses', async () => {
    const stage = await stageBox();
    const start = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 };
    await page.mouse.move(start.x, start.y);
    const wasPlaying = await playing();
    const before = await canvasBox();
    await page.keyboard.down('Space');
    await page.mouse.down();
    await page.mouse.move(start.x + 90, start.y + 30, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    const after = await canvasBox();
    expect(after.x - before.x).toBeCloseTo(90, 0);
    expect(after.y - before.y).toBeCloseTo(30, 0);
    // The Space that panned did not play.
    expect(await playing()).toBe(wasPlaying);
    // A tap of Space plays, another pauses.
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().playing === true);
    await shot('monitor-zoom-200-playing');
    expect(await page.locator('[data-studio="zoom-hint"]').isVisible()).toBe(true);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().playing === false);
    expect(await page.locator('[data-studio="zoom-hint"]').isVisible()).toBe(false);
  });

  it('plays on the press of Space away from a pannable monitor, and on its release over one', async () => {
    // Zoomed: the pointer over the timeline, Space is the player's, on the press.
    const lanes = await stillBox(page.locator('[data-lane="ruler"]'));
    await page.mouse.move(lanes.x + 40, lanes.y + lanes.height / 2);
    await page.keyboard.down('Space');
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().playing === true);
    await page.keyboard.up('Space');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().playing === false);
    // Over the zoomed monitor it waits for the release (it might have been a pan).
    const stage = await stageBox();
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await page.keyboard.down('Space');
    await quietFor(QUIET_MS);
    expect(await playing()).toBe(false);
    await page.keyboard.up('Space');
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().playing === true);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().playing === false);
  });

  it('goes back to Fit with its key, Shift+Z', async () => {
    const stage = await stageBox();
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await page.keyboard.press('Shift+KeyZ');
    await expect.poll(menuText).toMatch(/^Fit /);
    // At Fit there is nothing to pan: Space over the monitor is the player's, on the press.
    await page.keyboard.down('Space');
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().playing === true);
    await page.keyboard.up('Space');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().playing === false);
  });

  it('moves a clip dragged at 200 % by what the pointer moved in the picture’s own pixels', async () => {
    await choose('200%');
    const stage = await stageBox();
    const clip = async (): Promise<VideoClip> =>
      (await savedTimeline(page)).video
        .flatMap((track) => track.clips)
        .find((entry) => entry.id === 'playfield-1')!;
    const canvas = await canvasBox();
    // The middle of the picture, where the play is.
    const at = {
      x: Math.min(stage.x + stage.width - 40, Math.max(stage.x + 40, canvas.x + canvas.width / 2)),
      y: Math.min(
        stage.y + stage.height - 40,
        Math.max(stage.y + 40, canvas.y + canvas.height / 2),
      ),
    };
    await page.mouse.click(at.x, at.y);
    const before = (await clip()).transform.position.value as [number, number];
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.keyboard.down('Alt');
    await page.mouse.move(at.x + 100, at.y + 40, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    const after = (await clip()).transform.position.value as [number, number];
    const scale = (await canvasBox()).width / 1920;
    expect(after[0] - before[0]).toBeCloseTo(100 / scale, 0);
    expect(after[1] - before[1]).toBeCloseTo(40 / scale, 0);
    await page.keyboard.press('Control+KeyZ');
    await shot('monitor-zoom-200');
    await page.setViewportSize({ width: 1280, height: 720 });
    await shot('monitor-zoom-200-720');
  });
});
