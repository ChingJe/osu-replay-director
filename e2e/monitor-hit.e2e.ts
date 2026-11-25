// End-to-end check that what the studio's monitor outlines on hover is what a press grabs: with
// the playfield selected (its box is the whole picture), a text drawn above it is outlined when
// the pointer is on its glyphs, and a press there moves the text and leaves the playfield alone;
// a handle of the selected clip outlines nothing else and a press on it scales that clip.
import type { EditTimeline, VideoClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { nextFrames, settledBox } from './layout.ts';
import { addElement, openAutoStudio, placeElement } from './studio-elements.ts';
import { rulerBox, savedTimeline } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let text: VideoClip;
let play: VideoClip;

const MONITOR = '[data-studio="monitor"]';
const HOVER = '[data-studio="hover"]:not([hidden])';
/** The text's box (the added text's 400×200 box at (760, 440), offset to (300, 150)); its line fills the middle of it. */
const GLYPHS = { x: 500, y: 250 };

async function onMonitor(ref: { x: number; y: number }): Promise<{ x: number; y: number }> {
  const box = await settledBox(page.locator(MONITOR));
  const scale = box.width / 1920;
  return { x: box.x + ref.x * scale, y: box.y + ref.y * scale };
}

async function clips(): Promise<VideoClip[]> {
  const timeline: EditTimeline = await savedTimeline(page);
  return timeline.video.flatMap((track) => track.clips);
}

async function clipById(id: string): Promise<VideoClip> {
  return (await clips()).find((clip) => clip.id === id)!;
}

/** The clip the amber outline is on, and its label; null when there is none. */
async function hover(): Promise<{ clip: string | null; label: string } | null> {
  await nextFrames(page);
  return page.evaluate(() => {
    const node = document.querySelector('[data-studio="hover"]:not([hidden])');
    return node === null
      ? null
      : {
          clip: node.getAttribute('data-monitor-clip'),
          label: node.querySelector('.studio-hover__tag')?.textContent ?? '',
        };
  });
}

async function moveTo(at: { x: number; y: number }): Promise<void> {
  // A move away first: the outline is worked out for the pointer's new place.
  await page.mouse.move(at.x + 9, at.y + 9);
  await page.mouse.move(at.x, at.y);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  const id = await addElement(page, 'text');
  await page.fill('[data-field="option-text"]', 'WWWW WWWW');
  await page.locator('[data-field="option-text"]').blur();
  await placeElement(page, id, -460, -290);
  const all = await clips();
  text = all.find((clip) => clip.id === id)!;
  play = all.find((clip) => clip.kind === 'playfield')!;
  const ruler = await rulerBox(page);
  const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
  await page.mouse.click(ruler.x + (text.start + 500) * px, ruler.y + ruler.height / 2);
  await page.waitForFunction((target) => {
    const state = window.__ordTestPreview!.snapshot();
    return state.exact && Math.abs(state.time - target) < 200;
  }, text.start + 500);
});

afterAll(async () => {
  await launched?.close();
});

it('outlines the text over the selected playfield, and a press moves the text only', async () => {
  await page.locator(`[data-clip="${play.id}"]`).click();
  await page.waitForSelector('[data-studio="selection"]:not([hidden])');
  expect(await page.locator('[data-studio="selection"]').getAttribute('data-monitor-clip')).toBe(
    play.id,
  );
  const at = await onMonitor(GLYPHS);
  await moveTo(at);
  await page.waitForSelector(HOVER);
  const shown = await hover();
  expect(shown?.clip).toBe(text.id);
  expect(shown?.label).toMatch(/ · V\d+ · TXT$/);
  // Pressed where the outline is, the text is dragged.
  await page.mouse.down();
  // Alt is pressed after the button, so it does not pick the layer beneath (that is what Alt does
  // before a press): during the drag it only turns snapping off, so the text follows the pointer.
  await page.keyboard.down('Alt');
  await page.mouse.move(at.x + 40, at.y + 30, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  const moved = (await clipById(text.id)).transform.position.value as [number, number];
  expect(Math.abs(moved[0]) + Math.abs(moved[1])).toBeGreaterThan(10);
  expect((await clipById(play.id)).transform.position.value).toEqual([0, 0]);
  await expect
    .poll(() => page.locator('[data-studio="selection"]').getAttribute('data-monitor-clip'))
    .toBe(text.id);
});

it('outlines nothing else on the handle of the selected element, and a press there sizes its box', async () => {
  const handle = page.locator('[data-studio="selection"] [data-handle="size"]');
  const box = await settledBox(handle);
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x - 12, at.y - 12);
  await page.mouse.move(at.x, at.y);
  expect(await hover()).toBeNull();
  const before = (await clipById(text.id)).transform;
  await page.mouse.down();
  await page.mouse.move(at.x + 30, at.y + 30, { steps: 8 });
  await page.mouse.up();
  const after = (await clipById(text.id)).transform;
  // The box grew (a size is no scale, and has no keyframe); the play was not touched.
  expect(after.rect!.width).toBeGreaterThan(before.rect?.width ?? 0);
  expect(after.rect!.height).toBeGreaterThan(before.rect?.height ?? 0);
  expect(after.scale.value).toBe(before.scale.value);
  expect(after.position.keys).toEqual(before.position.keys);
  expect((await clipById(play.id)).transform.scale.value).toBe(1);
});
