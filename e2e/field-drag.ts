// Helpers of the end-to-end tests that drag the studio's number fields with the mouse.
import type { Locator, Page } from 'playwright';
import { waitForInspector } from './inspector.ts';

/** What a drag of a field showed: the field's value after each mouse move, and the pointer's travel. */
export interface FieldDrag {
  /** The value in the field before the press. */
  readonly before: number;
  /** The value in the field after each move, with the pixels the mouse had moved from the press. */
  readonly steps: readonly { readonly x: number; readonly value: number }[];
  /** The value after the button was released. */
  readonly after: number;
  /** Whether the browser locked the pointer during the drag. */
  readonly locked: boolean;
}

/**
 * The middle of `field` on the page. The inspector is drawn again when a file or picture it shows
 * becomes known, so a box asked for at that moment is the one of a field that is gone: it asks
 * again until the field drawn in its place has one.
 */
export async function fieldCentre(field: Locator): Promise<{ x: number; y: number }> {
  let box = null;
  for (let attempt = 0; attempt < 50 && box === null; attempt++) {
    box = await field.boundingBox();
    if (box === null) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (box === null) throw new Error('the field has no box on the page');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Lets the page lock the pointer for a drag, or not. Locked, the first moves after the lock are
 * dropped on purpose and when the lock lands depends on timing, so the checks that count exact
 * pixels drag unlocked (`dragField` does that); the check of the lock itself turns it on.
 */
export async function allowPointerLock(page: Page, allowed: boolean): Promise<void> {
  await page.evaluate((allow) => {
    const holder = window as unknown as { __realPointerLock?: Element['requestPointerLock'] };
    holder.__realPointerLock ??= Element.prototype.requestPointerLock;
    Element.prototype.requestPointerLock = allow
      ? holder.__realPointerLock
      : () => Promise.resolve();
  }, allowed);
}

/**
 * A point on `field` that is on the page now: the panel is scrolled to it, and the point is checked
 * to be the field's own (not what is over its place). A panel with many rows scrolls, and it draws
 * its rows again when what it shows changes (the previous edit's box, a file becoming known): a
 * point measured before that can be under another part of the window by the time the button goes
 * down, so it is measured again until the field is under it. (Scrolled by the page itself: the
 * panel may draw its rows again while Playwright waits for the node to be still.)
 */
async function pointOnField(page: Page, field: Locator): Promise<{ x: number; y: number }> {
  for (let attempt = 0; attempt < 20; attempt++) {
    await field.evaluate((node) => node.scrollIntoView({ block: 'nearest' }));
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const point = await fieldCentre(field);
    const under = await field.evaluate(
      (node, at) => node.contains(document.elementFromPoint(at.x, at.y)),
      point,
    );
    if (under) return point;
  }
  throw new Error('the field is not under its own middle on the page');
}

const shownValue = async (field: Locator): Promise<number> => Number(await field.inputValue());

/**
 * Presses on `field`, moves the mouse `moves` (pixels from the press, one entry per mouse move)
 * with the modifier keys `keys` held, and releases. Returns what the field showed along the way.
 */
export async function dragField(
  page: Page,
  field: Locator,
  moves: readonly number[],
  keys: readonly ('Shift' | 'Alt' | 'Control')[] = [],
): Promise<FieldDrag> {
  // A field of the inspector is the current selection's only once the inspector is drawn for it.
  await waitForInspector(page);
  await field.waitFor({ state: 'visible' });
  await allowPointerLock(page, false);
  const { x, y } = await pointOnField(page, field);
  const before = await shownValue(field);
  await page.mouse.move(x, y);
  for (const key of keys) await page.keyboard.down(key);
  await page.mouse.down();
  const steps: { x: number; value: number }[] = [];
  let locked = false;
  for (const move of moves) {
    await page.mouse.move(x + move, y);
    // The field is drawn by the same event loop: one frame lets a live value land.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    steps.push({ x: move, value: await shownValue(field) });
    locked ||= (await field.getAttribute('data-scrub-locked')) === 'true';
  }
  await page.mouse.up();
  for (const key of keys) await page.keyboard.up(key);
  return { before, steps, after: await shownValue(field), locked };
}

/**
 * The largest jump a drag made: the biggest change of the value from one step to the next (the
 * first from `before`), in units of the pixels the mouse moved in that step.
 */
export function largestPerPixel(drag: FieldDrag): number {
  let previous = { x: 0, value: drag.before };
  let worst = 0;
  for (const step of drag.steps) {
    const pixels = Math.abs(step.x - previous.x);
    if (pixels > 0) worst = Math.max(worst, Math.abs(step.value - previous.value) / pixels);
    previous = step;
  }
  return worst;
}
