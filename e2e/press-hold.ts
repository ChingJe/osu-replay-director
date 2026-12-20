// Helpers of the tests that press or tap a button right after a field was typed in: the press is
// held down while the panel gets the frames it draws in, as a person's press lasts, and the dialog
// the button opens is a stand-in that counts how often it was asked for. A click can also be made
// as a busy page takes it, its timers running after the next frame.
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

/** What `tapTouchTimersFirst` saw. */
export interface LateTap {
  /** How many clicks reached the element tapped. */
  readonly clicks: number;
  /** The text of the element asked for (empty when it has none), just before the mouse press. */
  readonly before: string;
  /** The same text right after the mouse press gave the button the focus, before the release. */
  readonly atPress: string;
  /** The value of the field `watch` names at the first frame drawn after the click; '' for none. */
  readonly nextFrame: string;
}

/**
 * Taps the middle of `selector` with a finger in the order a browser takes only now and then: the
 * touch begins and ends, the timers the page set at its end run, and only then the tap's mouse
 * press, release and click come, in one task. The browser's own touch input cannot be made to keep
 * that order, so the page makes the events: the touch's, then, after two frames, the tap's mouse
 * press, which gives the focus to the button unless the page cancelled it, as a browser's does (a
 * field typed in is left), the release on what is under the point, and the click on the nearest
 * element still in the page that holds both the element the press began on and the one under the
 * release. When the button was replaced in between, that is an element around it, as Chromium
 * makes it, and the click does not reach the button. The text of `read` is taken before the press
 * and right after it, so that a test can tell what leaving the field did. With `watch`, the value
 * of that field is also read at the next frame.
 */
export async function tapTouchTimersFirst(
  page: Page,
  selector: string,
  read: string,
  watch?: string,
): Promise<LateTap> {
  await page.locator(selector).scrollIntoViewIfNeeded();
  await page.evaluate((target) => {
    const button = document.querySelector<HTMLElement>(target)!;
    const box = button.getBoundingClientRect();
    const touch = {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: box.x + box.width / 2,
      clientY: box.y + box.height / 2,
      pointerId: 7,
      pointerType: 'touch',
      isPrimary: true,
    };
    button.dispatchEvent(new PointerEvent('pointerdown', { ...touch, buttons: 1 }));
    button.dispatchEvent(new PointerEvent('pointerup', { ...touch, buttons: 0 }));
  }, selector);
  // A timer of 0 ms set at the end of the touch has run once two frames are drawn.
  await drawFrames(page, 2);
  return page.evaluate(
    ({ target, read, watch }) => {
      const button = document.querySelector<HTMLElement>(target)!;
      const box = button.getBoundingClientRect();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      if (!button.contains(document.elementFromPoint(x, y))) {
        throw new Error(`Something covers the middle of ${target}`);
      }
      const text = (): string => document.querySelector(read)?.textContent ?? '';
      // The elements around the button as they are at the press: the click goes to the nearest of
      // them still in the page that holds what is under the release.
      const around: Element[] = [];
      for (let node: Element | null = button; node !== null; node = node.parentElement) {
        around.push(node);
      }
      let clicks = 0;
      const count = (event: Event): void => {
        if (event.target instanceof Element && event.target.closest(target) !== null) clicks++;
      };
      document.addEventListener('click', count, true);
      try {
        const before = text();
        const mouse = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y };
        if (button.dispatchEvent(new MouseEvent('mousedown', { ...mouse, buttons: 1 }))) {
          button.focus();
        }
        const atPress = text();
        const under = document.elementFromPoint(x, y);
        under?.dispatchEvent(new MouseEvent('mouseup', { ...mouse, buttons: 0 }));
        const holder = around.find((node) => node.isConnected && node.contains(under));
        holder?.dispatchEvent(new MouseEvent('click', { ...mouse, detail: 1 }));
        // The frame that the panels asked for during the tap draws before this one.
        return new Promise<LateTap>((resolve) => {
          requestAnimationFrame(() => {
            const field = watch === undefined ? null : document.querySelector(watch);
            resolve({
              clicks,
              before,
              atPress,
              nextFrame:
                field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
                  ? field.value
                  : '',
            });
          });
        });
      } finally {
        document.removeEventListener('click', count, true);
      }
    },
    { target: selector, read, watch },
  );
}

/**
 * Clicks the middle of `selector` with the mouse, as a busy page takes the click: the timers that
 * the page sets while the button is let go run only after the next frame, as they do when the
 * page has more to do than one frame allows. Returns whether `watch` is in the page at the first
 * frame drawn after the element's own `change`, once the frame callbacks asked for before it have
 * run.
 */
export async function clickTimersLate(
  page: Page,
  selector: string,
  watch: string,
): Promise<boolean> {
  await page.locator(selector).scrollIntoViewIfNeeded();
  await page.evaluate(
    ({ target, watch }) => {
      const real = window.setTimeout;
      const listening = new AbortController();
      const signal = listening.signal;
      // Only the callback and the delay are kept; a later clearTimeout cannot stop the inner run,
      // which the hold's idempotent finish tolerates.
      const late = ((run: () => void, ms?: number) =>
        real(() => requestAnimationFrame(() => real(run, 0)), ms)) as typeof setTimeout;
      (window as { __clickTimersLate?: Promise<boolean> }).__clickTimersLate = new Promise(
        (resolve, reject) => {
          // A press that ends in no click or no change still puts the page's timers back.
          real(() => {
            if (signal.aborted) return;
            window.setTimeout = real;
            listening.abort();
            reject(new Error(`no change on ${target} within 2 s of the click`));
          }, 2000);
          window.addEventListener('pointerup', () => (window.setTimeout = late), {
            capture: true,
            signal,
          });
          window.addEventListener('click', () => (window.setTimeout = real), {
            capture: true,
            signal,
          });
          window.addEventListener(
            'change',
            (event) => {
              if (!(event.target instanceof Element) || !event.target.matches(target)) return;
              requestAnimationFrame(() => {
                window.setTimeout = real;
                listening.abort();
                resolve(document.querySelector(watch) !== null);
              });
            },
            { signal },
          );
        },
      );
    },
    { target: selector, watch },
  );
  await page.click(selector);
  return page.evaluate(
    () => (window as { __clickTimersLate?: Promise<boolean> }).__clickTimersLate!,
  );
}
