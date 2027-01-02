import type { Page } from 'playwright';
import { expect } from 'vitest';
import { reloaded } from './practising.ts';

const CARD = '.tour-card';

interface CardShown {
  heading: string;
  text: string;
  /** Whether the card, in the window, covers what is pointed at or the picture. */
  outside: boolean;
  overTarget: boolean;
  overPicture: boolean;
  rings: number;
  /** Whether an open menu is over the card, which is under it. */
  underMenu: boolean;
  /** How many of the rings have nothing over them, a menu for one. */
  ringsOnTop: number;
}

export function cardShown(page: Page): Promise<CardShown> {
  return page.evaluate((selector) => {
    const card = document.querySelector<HTMLElement>(selector)!;
    const box = card.getBoundingClientRect();
    const over = (other: Element): boolean => {
      const { left, top, right, bottom } = other.getBoundingClientRect();
      return (
        Math.min(box.right, right) - Math.max(box.left, left) > 0 &&
        Math.min(box.bottom, bottom) - Math.max(box.top, top) > 0
      );
    };
    const seen = (wanted: string): Element[] =>
      [...document.querySelectorAll(wanted)].filter((one) => one.checkVisibility());
    const rings = seen('.tour-ring');
    const onTop = (ring: Element): boolean => {
      const { left, top, width, height } = ring.getBoundingClientRect();
      (ring as HTMLElement).style.pointerEvents = 'auto';
      const found = [
        document.elementFromPoint(left + 1, top + height / 2),
        document.elementFromPoint(left + width / 2, top + 1),
      ];
      (ring as HTMLElement).style.pointerEvents = '';
      return found.includes(ring);
    };
    const inDialog = card.closest('dialog') !== null;
    return {
      heading: card.querySelector('.tour-card__head')!.textContent!,
      text: [...card.querySelectorAll('p')].map((p) => p.textContent).join(' '),
      outside: box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight,
      overTarget: rings.some(over),
      overPicture: !inDialog && seen('[data-tour="picture"], [data-studio="monitor"]').some(over),
      underMenu: seen('[role="menu"]').some(over),
      rings: rings.length,
      ringsOnTop: rings.filter(onTop).length,
    };
  }, CARD);
}

/** Waits for step `step` (1 is the first) of the first tutorial; see `onStepOf`. */
export const onStep = (page: Page, step: number, text: string, rings = 1): Promise<void> =>
  onStepOf('First video', 7, page, step, text, rings);

/** Waits for step `step` of `tour` with `text` on its card, and checks where the card is. */
export async function onStepOf(
  tour: string,
  steps: number,
  page: Page,
  step: number,
  text: string,
  rings = 1,
): Promise<void> {
  const heading = `${tour} · ${step} / ${steps}`;
  await page.waitForFunction(
    ([card, head, words, frames]) => {
      const shown = document.querySelector<HTMLElement>(card);
      return (
        shown?.checkVisibility() === true &&
        shown.querySelector('.tour-card__head')?.textContent === head &&
        shown.textContent!.includes(words) &&
        [...document.querySelectorAll('.tour-ring')].filter((ring) => ring.checkVisibility())
          .length === frames
      );
    },
    [CARD, heading, text, rings] as const,
    { timeout: 30_000 },
  );
  expect(await cardShown(page), `${heading}: ${text}`).toMatchObject({
    outside: false,
    overTarget: false,
    overPicture: false,
    underMenu: false,
    ringsOnTop: rings,
  });
}

/** Presses a button of the card that has the practice made anew, and waits for the page. */
export async function pressAnew(page: Page, action: 'tour-back' | 'tour-return'): Promise<void> {
  const navigated = page.waitForEvent('framenavigated');
  await page.click(`${CARD} [data-action="${action}"]`);
  await navigated;
  await reloaded(page);
}
