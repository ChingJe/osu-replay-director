// End-to-end check of what clears the studio's selection and what the inspector shows then: a
// click on the black around the picture, on the empty part of a lane, between the tracks or below
// them (not a drag), and Ctrl+Shift+A; the inspector goes back to the Project (with its In and
// Out). A double press on a gap selects it ("Empty space"). The In and Out buttons under the
// monitor do what the keys do and show the marks and their length.
// Screenshots go to test-results/e2e.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { waitForInspector } from './inspector.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { stillBox, waitForStableLayout } from './layout.ts';
import { openAutoStudio } from './studio-elements.ts';
import { savedProjectWhen } from './saved.ts';
import { rulerBox } from './timeline-parts.ts';
import { saveShot } from './shots.ts';
import { quietFor, spacedBy } from './timing.ts';

let launched: LaunchedApp;
let page: Page;

const inspector = '[data-studio="inspector"]';
const CONTROLS = '[data-player="controls"] .controls';
const MONITOR = '[data-studio="monitor"]';
/** How long the page is watched for something that must not happen (a longer time is only safer). */
const QUIET_MS = 500;
/** A pause longer than the time in which two presses of a button make a double press. */
const CLICK_GAP_MS = 700;
/** Where the playhead's line is on the page (px): the video time it stands at, on the lanes. */
const playheadX = async (): Promise<number> =>
  (await page.locator('[data-studio="playhead"]').boundingBox())!.x;
/** Where the playhead stood when each mark was set. */
const markedAt = { in: 0, out: 0 };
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
  await page.locator('[data-lane="cards"] [data-kind="scene"]').first().click();
  await inspectorShowsSelection();
  await waitForInspector(page);
}

async function shot(name: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-stage .preview-canvas', '[data-studio="timeline"]']);
  await saveShot(page, name);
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
    expect(await page.locator(inspector).innerText()).toMatch(/master/i);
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
    expect(
      await page.locator('[data-lane="cards"] [data-clip][aria-selected="true"]').count(),
    ).toBe(0);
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

  it('on the empty part of a lane clears it too, and a drag from there draws a box instead', async () => {
    await selectClip();
    // The card music lane has nothing under the first seconds.
    const lane = await stillBox(page.locator('[data-lane="card-music"]'));
    const x = lane.x + 260;
    const y = lane.y + lane.height / 2;
    // A drag there
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 50, y + 3, { steps: 5 });
    expect(await page.locator('.tl-marquee').count()).toBe(1);
    await page.mouse.up();
    await inspectorShows('project');
    await selectClip();
    await page.mouse.click(x, y);
    await inspectorShows('project');
  });

  it('between the tracks and below them clears it', async () => {
    await selectClip();
    const note = await stillBox(page.locator('[data-row="section-video"] .tl-lane'));
    await page.mouse.click(note.x + note.width - 60, note.y + note.height / 2);
    await inspectorShows('project');
    await selectClip();
    const scroller = await stillBox(page.locator('[data-studio="timeline-scroll"]'));
    const rows = await stillBox(page.locator('.tl-grid'));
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

describe('Esc in the studio', () => {
  it('drops the selection and never leaves fullscreen', async () => {
    const fullScreen = () =>
      launched.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.isFullScreen(),
      );
    await launched.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]!.setFullScreen(true);
    });
    await expect.poll(fullScreen).toBe(true);
    await selectClip();
    await page.keyboard.press('Escape');
    await inspectorShows('project');
    // Nothing left to drop: Esc does nothing at all.
    await page.keyboard.press('Escape');
    await quietFor(QUIET_MS);
    expect(await fullScreen()).toBe(true);
    expect(await page.isVisible('.playback[data-studio]')).toBe(true);
    await launched.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]!.setFullScreen(false);
    });
    await expect.poll(fullScreen).toBe(false);
  });
});

describe('a gap', () => {
  it('is empty space for a single press, and "Empty space" for a double press', async () => {
    // The first card deleted leaves a gap before the second.
    await page.locator('[data-lane="cards"] [data-kind="scene"]').first().click();
    await page.keyboard.press('Delete');
    await page.waitForSelector('[data-lane="cards"] [data-gap]');
    const gap = page.locator('[data-lane="cards"] [data-gap]').first();
    await gap.click();
    await inspectorShows('project');
    // Not a double press: the gap between the two presses is longer than a double press allows,
    // so the second click is a single press again.
    await spacedBy(CLICK_GAP_MS);
    await gap.dblclick();
    await inspectorShows('empty space');
    // A click elsewhere on empty space goes back to the Project.
    const note = await stillBox(page.locator('[data-row="section-video"] .tl-lane'));
    await page.mouse.click(note.x + note.width - 60, note.y + note.height / 2);
    await inspectorShows('project');
    await page.keyboard.press('Control+KeyZ');
  });
});

describe('the In and Out buttons under the monitor', () => {
  const read = (name: string): Promise<string> =>
    page.locator(`[data-studio="${name}"]`).first().innerText();

  it('show no marks at first, with the buttons that need one off', async () => {
    expect(await read('io-in')).toBe('—');
    expect(await read('io-out')).toBe('—');
    expect(await read('io-length')).toBe('whole video');
    for (const name of ['go-in', 'go-out', 'io-clear']) {
      expect(await page.locator(`[data-studio="${name}"]`).isDisabled()).toBe(true);
    }
  });

  it('mark in and out at the playhead, as the keys do, and show them with the length', async () => {
    const ruler = await rulerBox(page);
    await page.mouse.click(ruler.x + 200, ruler.y + ruler.height / 2);
    await page.click('[data-studio="mark-in"]');
    markedAt.in = await playheadX();
    await page.mouse.click(ruler.x + 500, ruler.y + ruler.height / 2);
    await page.click('[data-studio="mark-out"]');
    markedAt.out = await playheadX();
    await page.waitForSelector('[data-flag="out"]');
    const saved = (await savedProjectWhen(page, (now) => now.project.inOut.out !== null)).project
      .inOut;
    expect(saved.in).not.toBeNull();
    expect(saved.out).toBeGreaterThan(saved.in!);
    expect(await read('io-in')).not.toBe('—');
    expect(await read('io-out')).not.toBe('—');
    expect(await read('io-length')).not.toBe('whole video');
    await page.keyboard.press('Control+Shift+KeyA');
    await inspectorShows('project');
    await shot('studio-io-controls');
  });

  it('go to In and Out move the playhead; Shift+I and Shift+O do too', async () => {
    const ruler = await rulerBox(page);
    const goes = async (act: () => Promise<void>, to: number): Promise<void> => {
      await page.mouse.click(ruler.x + 800, ruler.y + ruler.height / 2);
      await act();
      await expect.poll(async () => Math.abs((await playheadX()) - to)).toBeLessThan(2);
    };
    await goes(() => page.click('[data-studio="go-in"]'), markedAt.in);
    await goes(() => page.click('[data-studio="go-out"]'), markedAt.out);
    await goes(() => page.keyboard.press('Shift+KeyI'), markedAt.in);
    await goes(() => page.keyboard.press('Shift+KeyO'), markedAt.out);
  });

  it('fit in the transport row, in one row, at the widths of a laptop and below', async () => {
    const row = page.locator(CONTROLS);
    const frame = page.locator(MONITOR);
    for (const [width, height] of [
      [1280, 720],
      [1536, 864],
      [1920, 1080],
    ] as const) {
      await page.setViewportSize({ width, height });
      await waitForStableLayout(page, [CONTROLS, MONITOR]);
      // No control is cut or covered: each is inside the row, whole, none overlaps the next, and
      // all stand in one row.
      const boxes = await row.evaluate((node) =>
        [...node.querySelectorAll<HTMLElement>(':scope > *')]
          .filter((child) => child.offsetParent !== null)
          .map((child) => {
            const box = child.getBoundingClientRect();
            return {
              left: box.left,
              right: box.right,
              top: box.top,
              bottom: box.bottom,
              cut: child.scrollWidth > child.clientWidth + 1,
              name: `${child.className} ${child.scrollWidth}/${child.clientWidth}`,
            };
          }),
      );
      const area = (await row.boundingBox())!;
      for (const [index, box] of boxes.entries()) {
        expect(
          box.cut,
          `${width}: a control is cut: ${boxes.map((b) => `${b.name}@${Math.round(b.left)}-${Math.round(b.right)}`).join(' | ')} in ${Math.round(area.x)}-${Math.round(area.x + area.width)}`,
        ).toBe(false);
        expect(box.left).toBeGreaterThanOrEqual(area.x - 1);
        expect(box.right).toBeLessThanOrEqual(area.x + area.width + 1);
        for (const other of boxes.slice(index + 1)) {
          const apart = other.left >= box.right - 0.5 || other.right <= box.left + 0.5;
          expect(apart, `${width}: overlap`).toBe(true);
        }
      }
      const tops = boxes.map((box) => (box.top + box.bottom) / 2);
      expect(Math.max(...tops) - Math.min(...tops), `${width}: more than one row`).toBeLessThan(6);
      for (const name of ['mark-in', 'mark-out', 'go-in', 'go-out', 'io-clear']) {
        expect(await page.locator(`[data-studio="${name}"]`).isVisible()).toBe(true);
      }
      // The controls take nothing from the picture: with them hidden the monitor is as high.
      const withControls = (await frame.boundingBox())!.height;
      const cluster = page.locator('.studio-io');
      await cluster.evaluate((node: HTMLElement) =>
        node.style.setProperty('display', 'none', 'important'),
      );
      await waitForStableLayout(page, [MONITOR]);
      const without = (await frame.boundingBox())!.height;
      await cluster.evaluate((node: HTMLElement) => node.style.removeProperty('display'));
      await waitForStableLayout(page, [MONITOR]);
      expect(Math.abs(withControls - without), `${width}: the monitor shrank`).toBeLessThan(1);
      await shot(`studio-io-controls-${width}`);
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
  });

  it('clear takes both marks away', async () => {
    await page.click('[data-studio="io-clear"]');
    await page.waitForFunction(
      () => document.querySelector('[data-studio="io-in"]')?.textContent === '—',
    );
    expect(await read('io-length')).toBe('whole video');
    const saved = await savedProjectWhen(page, (now) => now.project.inOut.in === null);
    expect(saved.project.inOut).toEqual({ in: null, out: null });
  });
});
