// Helpers of the end-to-end tests that wait for something on a screen and, when it does not come,
// say what the screen shows instead of only that a selector timed out.
import type { Page } from 'playwright';

/** What the page shows now, in one line: the screen, the library's list and selection, dialogs, toasts and focus. */
export async function describeScreen(page: Page): Promise<string> {
  const seen = await page.evaluate(() => {
    const text = (node: Element | null): string =>
      (node?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const list = document.querySelector<HTMLElement>('#beatmap-sets');
    const focused = document.activeElement;
    const target = document.querySelector('#play-button');
    const box = target?.getBoundingClientRect();
    const top =
      box === undefined
        ? null
        : document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return {
      screen:
        document.querySelector('.playback') !== null
          ? 'playback'
          : document.querySelector('.library-top') !== null
            ? 'library'
            : 'neither',
      studio: document.querySelector('.playback[data-studio]') !== null,
      playbackState: document.querySelector<HTMLElement>('.playback')?.dataset.state ?? null,
      list: list === null ? null : { state: list.dataset.state, count: list.dataset.count },
      selectedRows: document.querySelectorAll('.library-set[aria-selected="true"]').length,
      detail: document.querySelector<HTMLElement>('.detail')?.dataset.state ?? null,
      detailText: text(document.querySelector('.detail')),
      dialogs: [...document.querySelectorAll('dialog[open], [role="dialog"]')].map(text),
      toasts: [...document.querySelectorAll('.toast')].map(text),
      focus: focused === null ? null : `${focused.tagName.toLowerCase()}#${focused.id}`,
      playButton:
        box === undefined
          ? null
          : {
              box: [box.x, box.y, box.width, box.height].map(Math.round),
              disabled: (target as HTMLButtonElement).disabled,
              // What a click at the button's centre would hit.
              hit:
                top === null
                  ? null
                  : top === target || target?.contains(top)
                    ? 'itself'
                    : top.outerHTML.slice(0, 160),
            },
    };
  });
  return JSON.stringify(seen);
}

/**
 * Clicks `selector` and, when that does not work in `timeout` ms, fails with what the screen
 * shows (see `describeScreen`).
 */
export async function clickOnScreen(page: Page, selector: string, timeout = 30_000): Promise<void> {
  try {
    await page.click(selector, { timeout });
  } catch (error) {
    const where = await describeScreen(page).catch((reason: unknown) => `unreadable: ${reason}`);
    throw new Error(`Clicking ${selector} failed within ${timeout} ms. The screen: ${where}`, {
      cause: error,
    });
  }
}

/** Waits for `selector` to be on the page; fails with what the screen shows when it is not in `timeout` ms. */
async function waitOnScreen(page: Page, selector: string, timeout = 30_000): Promise<void> {
  try {
    await page.waitForSelector(selector, { timeout });
  } catch (error) {
    const where = await describeScreen(page).catch((reason: unknown) => `unreadable: ${reason}`);
    throw new Error(`${selector} did not appear within ${timeout} ms. The screen: ${where}`, {
      cause: error,
    });
  }
}

/**
 * Leaves the studio by its Library button and waits until the library shows `ready` (the library
 * screen by default). Leaving is asynchronous (what the studio holds is written first), so a
 * test that acts on the library or on the saved files waits through this.
 */
export async function leaveToLibrary(page: Page, ready = '.library-top'): Promise<void> {
  await clickOnScreen(page, 'button:has-text("Library")');
  await waitOnScreen(page, ready);
}
