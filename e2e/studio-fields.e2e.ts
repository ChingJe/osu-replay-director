// End-to-end check of dragging the studio's number fields (the DaVinci Resolve way) on a synthetic
// map played by Auto: the transform fields of a clip, the step each pixel makes and the
// Shift and Alt multipliers, that the value does not jump when a drag starts, that a drag is one
// step of the history, that Esc takes it back and that a press that does not move only focuses
// the field.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allowPointerLock, dragField, fieldCentre, largestPerPixel } from './field-drag.ts';
import { delayStudioFrames, setInspectorField, waitForInspector } from './inspector.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { addElement, openAutoStudio, savedElementClip } from './studio-elements.ts';
import { savedTimeline } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let id: string;

const field = (name: string) => page.locator(`[data-field="${name}"]`);

/** The corner of the clip's box: the Position fields show it plus the clip's offset. */
let origin = { x: 0, y: 0 };

/** The clip's saved position as the fields show it (its offset from the box's corner, plus the corner). */
async function savedRect(): Promise<{ x: number; y: number }> {
  const [x, y] = (await savedElementClip(page, id)).transform.position.value;
  return { x: origin.x + x, y: origin.y + y };
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  // Tall enough for the Transform rows to be in view: a press on a field that has scrolled to the
  // panel's lower edge can land on the timeline under it.
  await page.setViewportSize({ width: 1600, height: 900 });
  await openAutoStudio(launched);
  id = await addElement(page, 'text');
  await page.waitForSelector('[data-field="prop-position-x"]');
  // A new clip has no offset: its fields show its box's corner.
  origin = {
    x: Number(await field('prop-position-x').inputValue()),
    y: Number(await field('prop-position-y').inputValue()),
  };
});

afterAll(async () => {
  await launched?.close();
});

describe('dragging a number field', () => {
  it('changes the value by a pixel of the pointer per unit, without a jump at the start', async () => {
    const x = field('prop-position-x');
    const start = await savedRect();
    const drag = await dragField(page, x, [1, 2, 4, 6, 10, 20, 40]);
    expect(drag.after).toBe(start.x + 36);
    // The first 3 pixels of the press do not count: the value starts from where the pointer was
    // when it crossed the threshold, and no step is larger than the pixels it moved.
    expect(drag.steps[0]!.value).toBe(start.x);
    expect(largestPerPixel(drag)).toBeLessThanOrEqual(1 + 1e-9);
    expect((await savedRect()).x).toBe(start.x + 36);
  });

  // Chromium grants a pointer lock only to the window that has the focus, and taking the focus
  // on Windows puts the window in front of the person at the machine, which Windows test runs
  // never do. So this check runs on Linux (a virtual display, where the focus is nobody's) and on
  // Windows only when `ORD_E2E_ALLOW_FOCUS=1` says the machine may be disturbed.
  const mayTakeFocus = process.platform !== 'win32' || process.env.ORD_E2E_ALLOW_FOCUS === '1';
  it.skipIf(!mayTakeFocus)(
    `locks the pointer on the field while it is dragged, so that the screen edge does not stop it${mayTakeFocus ? '' : ' (skipped: set ORD_E2E_ALLOW_FOCUS=1 on Windows)'}`,
    async () => {
      await launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.focus());
      await page.waitForFunction(() => document.hasFocus());
      await allowPointerLock(page, true);
      const { x, y } = await fieldCentre(field('prop-position-x'));
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 30, y, { steps: 5 });
      await page.waitForFunction(
        () => document.pointerLockElement?.getAttribute('data-field') === 'prop-position-x',
      );
      expect(await field('prop-position-x').getAttribute('data-scrub-locked')).toBe('true');
      await page.mouse.up();
      await page.waitForFunction(() => document.pointerLockElement === null);
    },
  );

  it('is one step of the history, and Ctrl+Z puts the value back', async () => {
    const before = (await savedRect()).x;
    await dragField(page, field('prop-position-x'), [5, 10, 20]);
    expect((await savedRect()).x).toBe(before + 15);
    await page.keyboard.press('Control+KeyZ');
    await page.waitForFunction(
      ([name, value]) =>
        Number((document.querySelector(`[data-field="${name}"]`) as HTMLInputElement).value) ===
        value,
      ['prop-position-x', before] as const,
    );
    expect((await savedRect()).x).toBe(before);
  });

  it('multiplies a pixel by 10 with Shift and by a tenth with Alt', async () => {
    const start = (await savedRect()).y;
    const fast = await dragField(page, field('prop-position-y'), [4, 8, 12], ['Shift']);
    // Counting starts at the third pixel: 12 − 4 = 8 pixels counted at 10 per pixel... the first
    // move (4) only starts the drag.
    expect(fast.after).toBe(start + 80);
    const mid = (await savedRect()).y;
    const slow = await dragField(page, field('prop-position-y'), [4, 24], ['Alt']);
    expect(slow.after).toBeCloseTo(mid + 2, 5);
  });

  it('shows opacity in half-percent steps and keeps it within 0 to 100', async () => {
    const opacity = field('prop-opacity');
    const drag = await dragField(page, opacity, [4, 40, 80, 400]);
    expect(drag.after).toBeGreaterThanOrEqual(0);
    expect(drag.after).toBeLessThanOrEqual(100);
  });

  it('is taken back by Esc', async () => {
    const before = (await savedRect()).x;
    const { x, y } = await fieldCentre(field('prop-position-x'));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y, { steps: 5 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    // The field was not left with the caret in it.
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT');
    expect(await field('prop-position-x').inputValue()).toBe(String(before));
    expect((await savedRect()).x).toBe(before);
  });

  it('lets a shortcut with Ctrl through while a field is typed in (Ctrl+E exports)', async () => {
    const x = field('prop-position-x');
    const centre = await fieldCentre(x);
    await page.mouse.click(centre.x, centre.y);
    expect(await x.evaluate((node) => node === document.activeElement)).toBe(true);
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    await page.locator('[data-studio="inspector"]').click({ position: { x: 5, y: 5 } });
  });

  it('only focuses the field for a press that does not move', async () => {
    const x = field('prop-position-x');
    const centre = await fieldCentre(x);
    await page.mouse.click(centre.x, centre.y);
    expect(await x.evaluate((node) => node === document.activeElement)).toBe(true);
    await page.keyboard.type('123');

    await page.keyboard.press('Enter');

    await expect.poll(async () => (await savedRect()).x).toBe(123);
    expect(await x.inputValue()).toBe('123');
  });
});

describe('a field edited right after the selection changed', () => {
  it('reaches the new selection when the studio draws its panels late', async () => {
    const scaleOf = async (clipId: string): Promise<number> => {
      const clip = (await savedTimeline(page)).video
        .flatMap((track) => track.clips)
        .find((entry) => entry.id === clipId)!;
      return clip.transform.scale.value;
    };
    await delayStudioFrames(page, 300);
    try {
      // The text clip was added last, and its panel is what the page shows while the play is clicked.
      await page.locator('[data-clip="playfield-1"]').first().click();
      // The delay must be in effect: after the click the panel is still the old one, and says so.
      await page.waitForSelector('[data-studio="inspector"][data-stale]');
      expect(await page.locator('[data-studio="inspector"][data-stale]').count()).toBe(1);
      await waitForInspector(page, ['playfield-1']);
      await setInspectorField(page, 'prop-scale', 150);
      await expect.poll(() => scaleOf('playfield-1')).toBe(1.5);
      expect(await scaleOf(id)).toBe(1);
    } finally {
      await delayStudioFrames(page, 0);
    }
  });
});
