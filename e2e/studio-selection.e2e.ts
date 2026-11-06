// End-to-end check of what clears the studio's selection and what the inspector shows then: a
// click on the black around the picture, on the empty part of a lane, between the tracks or below
// them (not a drag), and Ctrl+Shift+A; the inspector goes back to the Project (with its In and
// Out). A double press on a gap selects it ("Empty space").
// Screenshots go to test-results/e2e.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;

const inspector = '[data-studio="inspector"]';
const kind = (): Promise<string> =>
  page.locator(`${inspector} .studio-insp__kind`).first().innerText();

/** Waits until the inspector's heading says `text`. */
async function inspectorShows(text: string): Promise<void> {
  await page.waitForFunction(
    ({ selector, wanted }) =>
      document.querySelector(selector)?.textContent?.toLowerCase().startsWith(wanted) === true,
    { selector: `${inspector} .studio-insp__kind`, wanted: text.toLowerCase() },
  );
}

/** Waits until the inspector shows something other than the Project. */
async function inspectorShowsSelection(): Promise<void> {
  await page.waitForFunction((selector) => {
    const text = document.querySelector(selector)?.textContent?.toLowerCase() ?? '';
    return text !== '' && !text.startsWith('project');
  }, `${inspector} .studio-insp__kind`);
}

/** Selects a scene clip of the main track; the inspector shows it then. */
async function selectClip(): Promise<void> {
  await page.locator('[data-lane="main"] [data-kind="scene"]').first().click();
  await inspectorShowsSelection();
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForSelector('[data-lane="ruler"]', { state: 'visible' });
});

afterAll(async () => {
  await launched?.close();
});

describe('clicking on nothing', () => {
  it('starts at the Project when nothing is selected', async () => {
    await inspectorShows('project');
    expect(await page.locator(inspector).innerText()).toMatch(/in and out/i);
  });

  it('on the black around the picture clears the selection', async () => {
    await selectClip();
    const stage = (await page.locator('.playback-stage').boundingBox())!;
    const canvas = (await page.locator('.playback-stage .preview-canvas').boundingBox())!;
    // The stage is wider than the picture, or taller: a point in the black beside it.
    const black =
      canvas.x - stage.x > 12
        ? { x: stage.x + 6, y: stage.y + stage.height / 2 }
        : { x: stage.x + stage.width / 2, y: stage.y + 6 };
    await page.mouse.click(black.x, black.y);
    await inspectorShows('project');
    expect(await page.locator('[data-lane="main"] [data-clip][aria-selected="true"]').count()).toBe(
      0,
    );
  });

  it('keeps the selection when the press on the black is dragged, or Ctrl is held', async () => {
    await selectClip();
    const stage = (await page.locator('.playback-stage').boundingBox())!;
    const canvas = (await page.locator('.playback-stage .preview-canvas').boundingBox())!;
    const x = canvas.x - stage.x > 12 ? stage.x + 6 : stage.x + stage.width / 2;
    const y = canvas.x - stage.x > 12 ? stage.y + stage.height / 2 : stage.y + 6;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 25, y + 25, { steps: 5 });
    await page.mouse.up();
    expect(await kind()).not.toMatch(/project/i);
    await page.keyboard.down('Control');
    await page.mouse.click(x, y);
    await page.keyboard.up('Control');
    expect(await kind()).not.toMatch(/project/i);
  });

  it('on the empty part of a lane clears it too, and a drag from there does not', async () => {
    await selectClip();
    const lane = (await page
      .locator('[data-lane="a1"], [data-row="track"] .tl-lane')
      .last()
      .boundingBox())!;
    // Beyond the video, to the right of every clip of the last track.
    const x = lane.x + lane.width - 40;
    const y = lane.y + lane.height / 2;
    await page.mouse.move(x - 200, y);
    await page.mouse.down();
    await page.mouse.move(x - 150, y, { steps: 5 });
    await page.mouse.up();
    expect(await kind()).not.toMatch(/project/i);
    await page.mouse.click(x, y);
    await inspectorShows('project');
  });

  it('between the tracks and below them clears it', async () => {
    await selectClip();
    const note = (await page.locator('[data-row="section-video"] .tl-lane').boundingBox())!;
    await page.mouse.click(note.x + note.width - 60, note.y + note.height / 2);
    await inspectorShows('project');
    await selectClip();
    const scroller = (await page.locator('[data-studio="timeline-scroll"]').boundingBox())!;
    const rows = (await page.locator('.tl-grid').boundingBox())!;
    // Below the last row, when the rows leave room.
    const below = rows.y + rows.height + 4;
    if (below < scroller.y + scroller.height - 20) {
      await page.mouse.click(scroller.x + scroller.width / 2, below);
      await inspectorShows('project');
    }
  });

  it('with Ctrl+Shift+A, in the timeline and on the monitor', async () => {
    await selectClip();
    await page.keyboard.press('Control+Shift+KeyA');
    await inspectorShows('project');
    await selectClip();
    await page.locator('[data-studio="monitor"]').focus();
    await page.keyboard.press('Control+Shift+KeyA');
    await inspectorShows('project');
  });

  it('after an element was selected on the monitor, shows the project too', async () => {
    const frame = (await page.locator('[data-studio="monitor"]').boundingBox())!;
    // The picture shows a card at the start: a click in its middle may select a card's clip.
    await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height / 2);
    await page.keyboard.press('Control+Shift+KeyA');
    await inspectorShows('project');
  });
});

describe('a gap', () => {
  it('is empty space for a single press, and "Empty space" for a double press', async () => {
    // The first card deleted leaves a gap before the second.
    await page.locator('[data-lane="main"] [data-kind="scene"]').first().click();
    await page.keyboard.press('Delete');
    await page.waitForSelector('[data-lane="main"] [data-gap]');
    const gap = page.locator('[data-lane="main"] [data-gap]').first();
    await gap.click();
    await inspectorShows('project');
    // Not a third press of the same place in a row.
    await page.waitForTimeout(700);
    await gap.dblclick();
    await inspectorShows('empty space');
    // A click elsewhere on empty space goes back to the Project.
    const note = (await page.locator('[data-row="section-video"] .tl-lane').boundingBox())!;
    await page.mouse.click(note.x + note.width - 60, note.y + note.height / 2);
    await inspectorShows('project');
    await page.keyboard.press('Control+KeyZ');
  });
});
