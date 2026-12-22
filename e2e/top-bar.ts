// What the studio's top bar must keep whole on a narrow window.
import type { Page } from 'playwright';
import { expect } from 'vitest';
import { waitForStableLayout } from './layout.ts';

const NAME = '[data-studio="project-name"]';
/** A longer name is cut, but never to less than this, px. */
const LEAST_NAME = 100;
/** `No mods` is whole; longer mods are cut, but never to less, px. */
const NO_MODS = 'No mods';
const LEAST_MODS = 48;
/** A longer notice is cut, but never to less, px. */
const LEAST_NOTICE = 120;

/** Checks the bar at the window's size now; `what` says in a failure which state it is in. */
export async function expectWholeBar(page: Page, what: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-top', '[data-studio="save-status"]']);
  const bar = await page.locator('.playback-top').evaluate((node, nameButton) => {
    const box = (selector: string) => node.querySelector(selector)?.getBoundingClientRect();
    const text = node.querySelector(`${nameButton} .studio-project__text`)!;
    const right = node.getBoundingClientRect().right;
    const mods = node.querySelector<HTMLElement>('.auto-mods .select__btn .val');
    /** The width of the words uncut, with the parts of a pixel `scrollWidth` leaves out. */
    const wholeWidth = (words: HTMLElement): number => {
      const copy = words.cloneNode(true) as HTMLElement;
      copy.style.cssText = 'position: absolute; width: max-content; max-width: none';
      words.after(copy);
      const { width } = copy.getBoundingClientRect();
      copy.remove();
      return width;
    };
    return {
      over: node.scrollWidth - node.clientWidth,
      exportWidth: box('.playback-export')?.width ?? 0,
      exportOver: (box('.playback-export')?.right ?? Infinity) - right,
      name: box(nameButton)!.width,
      nameCut: text.scrollWidth > text.clientWidth,
      mods: mods?.getBoundingClientRect().width ?? null,
      modsCut: mods !== null && wholeWidth(mods) > mods.getBoundingClientRect().width + 0.01,
      modsText: mods?.textContent ?? '',
    };
  }, NAME);
  expect(bar.over, `${what}: the bar overflows`).toBeLessThanOrEqual(1);
  expect(bar.exportWidth, `${what}: Export has no room`).toBeGreaterThan(20);
  expect(bar.exportOver, `${what}: Export is off the bar`).toBeLessThanOrEqual(0);
  if (bar.nameCut) expect(bar.name, `${what}: the name`).toBeGreaterThanOrEqual(LEAST_NAME);
  if (!bar.modsCut) return;
  expect(bar.modsText, `${what}: the mods are cut`).not.toBe(NO_MODS);
  expect(bar.mods, `${what}: the mods`).toBeGreaterThanOrEqual(LEAST_MODS);
}

/** The widths of the controls that give way, px. */
export function givingWidths(page: Page): Promise<(number | undefined)[]> {
  return page
    .locator('.playback-top')
    .evaluate(
      (bar, name) =>
        [name, '.auto-mods', '[data-player="skin"]'].map(
          (selector) => bar.querySelector(selector)?.getBoundingClientRect().width,
        ),
      NAME,
    );
}

/** Checks that the notice in the bar can be read and its buttons pressed, and that it stays in the bar. */
export async function expectReadableNotice(page: Page, what: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-top .toast']);
  const notice = await page.locator('.playback-top').evaluate((bar) => {
    const toast = bar.querySelector('.toast')!;
    const text = toast.querySelector('.msg')!;
    const [outer, inner] = [bar.getBoundingClientRect(), toast.getBoundingClientRect()];
    return {
      text: text.getBoundingClientRect().width,
      cut: text.scrollWidth > text.clientWidth,
      inside:
        inner.left >= outer.left &&
        inner.right <= outer.right &&
        inner.top >= outer.top &&
        inner.bottom <= outer.bottom,
      covered: [...toast.querySelectorAll('button')]
        .filter((button) => {
          const { x, y, width, height } = button.getBoundingClientRect();
          return !button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        })
        .map((button) => button.textContent || button.getAttribute('aria-label')),
      buttons: toast.querySelectorAll('button').length,
    };
  });
  expect(notice.inside, `${what}: the notice leaves the bar`).toBe(true);
  expect(notice.buttons, `${what}: the notice’s buttons`).toBe(2);
  expect(notice.covered, `${what}: buttons that cannot be pressed`).toEqual([]);
  if (notice.cut) expect(notice.text, `${what}: the notice`).toBeGreaterThanOrEqual(LEAST_NOTICE);
}
