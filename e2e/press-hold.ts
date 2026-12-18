// Helpers of the tests that press or tap a button right after a field was typed in: the press is
// held down while the panel gets the frames it draws in, as a person's press lasts, and the dialog
// the button opens is a stand-in that counts how often it was asked for.
import type { ElectronApplication, Page } from 'playwright';

/** Replaces the open dialog of the app with one that answers "cancelled" and counts the asks. */
export async function countOpenDialogs(app: ElectronApplication): Promise<() => Promise<number>> {
  await app.evaluate(({ dialog }) => {
    const asked = globalThis as { __openDialogAsked?: number };
    asked.__openDialogAsked = 0;
    dialog.showOpenDialog = (async () => {
      asked.__openDialogAsked = (asked.__openDialogAsked ?? 0) + 1;
      return { canceled: true, filePaths: [] };
    }) as typeof dialog.showOpenDialog;
  });
  return () =>
    app.evaluate(() => (globalThis as { __openDialogAsked?: number }).__openDialogAsked ?? 0);
}

/** Lets the page draw `count` frames. */
function drawFrames(page: Page, count: number): Promise<void> {
  return page.evaluate(
    (frames) =>
      new Promise<void>((resolve) => {
        let left = frames;
        const tick = (): void => (--left === 0 ? resolve() : void requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    count,
  );
}

/**
 * Presses the main button over `selector`, runs `whileDown` (what the press causes: the field
 * left is committed), lets the page draw `frames` frames and lets go. A click is made only when
 * the element under the pointer at the release is the one the press began on.
 */
export async function pressHeld(
  page: Page,
  selector: string,
  whileDown: () => Promise<void>,
  frames = 6,
): Promise<void> {
  // A control scrolled out of its panel's view would leave the press on what covers it.
  await page.locator(selector).scrollIntoViewIfNeeded();
  const box = (await page.locator(selector).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await whileDown();
  await drawFrames(page, frames);
  await page.mouse.up();
}

/**
 * Taps the middle of `selector` with a finger, through the browser's own touch input: the touch
 * begins, the page draws `frames` frames and it ends. The click of a tap is not part of the touch:
 * the browser makes it from the gesture once the end of the touch is handled, in a task of its own.
 */
export async function tapTouch(page: Page, selector: string, frames = 3): Promise<void> {
  const target = page.locator(selector);
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // A touch goes to whatever is on top at its point: another panel may cover a part of this one.
  const onTop = await target.evaluate(
    (element, { x, y }) => element.contains(document.elementFromPoint(x, y)),
    point,
  );
  if (!onTop) throw new Error(`Something covers the middle of ${selector}`);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await drawFrames(page, frames);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}
