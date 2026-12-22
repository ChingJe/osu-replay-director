// End-to-end check of the studio's number fields that need the window to have the focus (so this
// file runs alone): the pointer is locked on a field while it is dragged, and a press that does
// not move only focuses the field, which then takes typing. And of a slider that Esc is pressed
// on, whose drag is the browser's own. The other field checks are in studio-panel.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allowPointerLock, dragField, fieldCentre } from './field-drag.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForInspector } from './inspector.ts';
import { settledBox } from './layout.ts';
import { addElement, openAutoStudio, savedElementClip } from './studio-elements.ts';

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
  // One drag first, as the field is used by hand before the checks below.
  await dragField(page, field('prop-position-x'), [1, 2, 4, 6, 10, 20, 40]);
});

afterAll(async () => {
  await launched?.close();
});

describe('a slider that is dragged when Esc is pressed', () => {
  it('goes back and stays there until the next drag, and the clip stays selected', async () => {
    await waitForInspector(page, [id]);
    const slider = page.locator(
      '[data-studio="inspector"] [data-prop^="option:"] input[type="range"]',
    );
    const options = async (): Promise<string> =>
      JSON.stringify((await savedElementClip(page, id)).options);
    const [value, saved] = [await slider.first().inputValue(), await options()];
    /** Drags from the middle of the slider to the right; whether Esc comes before the release. */
    const drag = async (escaped: boolean): Promise<void> => {
      const { x: left, y: top, width, height } = await settledBox(slider.first());
      const [x, y] = [left + width / 2, top + height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + width / 4, y, { steps: 3 });
      expect(await slider.first().inputValue()).not.toBe(value);
      if (escaped) {
        await page.keyboard.press('Escape');
        expect(await slider.first().inputValue()).toBe(value);
        await page.mouse.move(x + width / 3, y, { steps: 3 });
        expect(await slider.first().inputValue()).toBe(value);
      }
      await page.mouse.up();
      await waitForInspector(page, [id]);
    };
    await drag(true);
    expect(await slider.first().inputValue()).toBe(value);
    expect(await options()).toBe(saved);
    await drag(false);
    await expect.poll(options).not.toBe(saved);
    // One step: the drag taken back made none.
    await page.keyboard.press('Control+KeyZ');
    await expect.poll(options).toBe(saved);
    await waitForInspector(page, [id]);
  });
});

describe('a number field that needs the focus', () => {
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
});
