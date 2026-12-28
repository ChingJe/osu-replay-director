// Helpers of the end-to-end tests that read or edit the studio's inspector.
//
// The studio draws its panels on the frame after a change, so for a moment after a selection
// changes the inspector on the page is still the previous selection's: its fields are there, but
// an edit made to them reaches the clip that was selected before. The inspector marks itself
// `data-stale` from the change to the frame that draws it, and `data-shows` names what it was
// drawn for. A test that selects something and then touches an inspector field waits here first.
import type { Page } from 'playwright';

const INSPECTOR = '[data-studio="inspector"]';

/**
 * Waits until the inspector is drawn for the studio's current selection. With `shows` it also
 * checks what it was drawn for (and that there is an inspector): every id given is among the
 * selected clips, or it is one of `project`, `tracks`, `gap`, `transition`. A clip that is linked
 * is selected with its link, so the panel may show more clips than the ones named.
 */
export async function waitForInspector(
  page: Page,
  shows?: string | readonly string[],
): Promise<void> {
  const want = shows === undefined ? null : typeof shows === 'string' ? [shows] : [...shows];
  await page.waitForFunction(
    ([selector, expected]) => {
      const body = document.querySelector(selector as string);
      // Without an inspector on the page (another screen) there is nothing to wait for.
      if (body === null) return expected === null;
      if (body.hasAttribute('data-stale')) return false;
      if (expected === null) return true;
      const shown = (body.getAttribute('data-shows') ?? '').split(',');
      return (expected as string[]).every((id) => shown.includes(id));
    },
    [INSPECTOR, want] as const,
  );
}

/**
 * Sets the inspector's number field `name` to `value` the way a typed entry does (the field's
 * value is set and it commits), after the inspector shows the current selection.
 */
export async function setInspectorField(
  page: Page,
  name: string,
  value: number | string,
): Promise<void> {
  await waitForInspector(page);
  await page.evaluate(
    ([field, text]) => {
      const input = document.querySelector<HTMLInputElement>(
        `[data-studio="inspector"] [data-field="${field}"]`,
      );
      if (input === null) throw new Error(`The inspector has no field ${field}`);
      input.value = text;
      input.dispatchEvent(new Event('change'));
    },
    [name, String(value)] as const,
  );
}

/**
 * Delays the frame the studio draws its panels on by `ms`, as a slow machine does: a test that
 * edits the inspector right after a selection change then meets the previous panel unless it
 * waits for it (`waitForInspector`). Only the studio's own callback is delayed (it is found by
 * what it calls), so `nextFrames` and the page's other frames keep their pace. `0` puts the
 * page's own `requestAnimationFrame` back.
 */
export async function delayStudioFrames(page: Page, ms: number): Promise<void> {
  await page.evaluate((delay) => {
    const holder = window as unknown as { __realRaf?: typeof requestAnimationFrame };
    holder.__realRaf ??= window.requestAnimationFrame.bind(window);
    const real = holder.__realRaf;
    if (delay === 0) {
      window.requestAnimationFrame = real;
      return;
    }
    window.requestAnimationFrame = (callback) =>
      real((time) => {
        if (callback.toString().includes('updateStatus')) {
          setTimeout(() => callback(time), delay);
        } else callback(time);
      });
  }, ms);
}

/**
 * Chooses `skinId` in the Skin row of the selected playfield clip's inspector. The inspector is
 * drawn again when the project changes under it (a measured loudness, say), which closes an open
 * menu, so a menu that closes before the choice is made is opened again.
 */
export async function chooseClipSkin(page: Page, skinId: string): Promise<void> {
  const select = '[data-select="clip-skin"]';
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    await waitForInspector(page);
    try {
      await page.click(`${select} .select__btn`, { timeout: 5000 });
      await page.click(`${select} [role="option"][data-value="${skinId}"]`, { timeout: 5000 });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`The skin ${skinId} could not be chosen in the inspector`, { cause: lastError });
}

/**
 * What of `panel` is wider than it: the panel's own sideways scroll, and the elements whose right
 * edge is past the panel's (the colour input of a swatch is larger than the swatch, which clips it).
 */
export async function overflowOf(
  page: Page,
  panel: string,
): Promise<{ scroll: number; over: string[] }> {
  return page.$eval(panel, (node) => {
    // The right edge of the part the content lives in: a vertical scrollbar takes the rest.
    const edge = node.getBoundingClientRect().left + node.clientLeft + node.clientWidth;
    return {
      scroll: node.scrollWidth - node.clientWidth,
      over: [...node.querySelectorAll('*')]
        .filter((child) => child.parentElement?.closest('.studio-swatch') == null)
        .filter((child) => child.getBoundingClientRect().width > 0)
        .filter((child) => child.getBoundingClientRect().right > edge + 0.5)
        .slice(0, 6)
        .map((child) => {
          const row = child.closest('[data-prop]')?.getAttribute('data-prop');
          const name = child.getAttribute('data-field') ?? child.getAttribute('data-act');
          return `${child.tagName}.${child.className}|${row}|${name}|${child.textContent?.slice(0, 20)}|${Math.round(child.getBoundingClientRect().right - edge)}`;
        }),
    };
  });
}
