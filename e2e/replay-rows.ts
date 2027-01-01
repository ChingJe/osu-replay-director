// Measurements of the detail panel's lists of replays (`.replay-rows`).
import type { Page } from 'playwright';

/** A name of 15 ordinary letters. */
const LONG_NAME = 'abcdefghijklmno';
const FULLEST = 'data-fullest';

/**
 * Ends `list` with a copy of its first row that holds the most a row can: eight mods, place 100,
 * a combo of five digits, three sources, the longest words, and a name of 15 letters.
 */
export async function addFullestRow(page: Page, list: string): Promise<void> {
  await page.$eval(
    list,
    (element, { name, fullest }) => {
      const row = element.children[1]!.cloneNode(true) as HTMLElement;
      row.setAttribute(fullest, '');
      const span = (kind: string, text: string): HTMLElement => {
        const made = document.createElement('span');
        made.className = kind;
        made.textContent = text;
        return made;
      };
      const set = (selector: string, text: string): void => {
        const node = row.querySelector(selector);
        if (node !== null) node.textContent = text;
      };
      const mods = ['EZ', 'HD', 'DT', 'FL', 'NF', 'SO', 'SD', 'TD'];
      row.querySelector('.mods')!.replaceChildren(...mods.map((mod) => span('mod', mod)));
      set('.pl', name);
      set('.combo', '12,345x');
      set('.leaderboard__place', '#100');
      set('[data-action="download-score"] .replay-row__label', 'Downloading…');
      row
        .querySelector('.replay-row__sources')
        ?.replaceChildren(...['Imported', 'stable', 'lazer'].map((text) => span('src', text)));
      if (row.querySelector('.leaderboard__place') === null) {
        row.querySelector('.failed-note')?.remove();
        row.querySelector('.replay-row__player')!.append(span('failed-note', 'Failed, went on'));
      }
      element.append(row);
    },
    { name: LONG_NAME, fullest: FULLEST },
  );
}

export async function removeFullestRows(page: Page): Promise<void> {
  await page.$$eval(`[${FULLEST}]`, (rows) => {
    for (const row of rows) row.remove();
  });
}

/** Gives the panel's body the width that makes its list `width` wide; null gives it back. */
export async function setListWidth(page: Page, width: number | null): Promise<void> {
  await page.$eval(
    '#detail .detail__body',
    (body, next) => {
      const { style } = body as HTMLElement;
      const padding = getComputedStyle(body);
      style.boxSizing = next === null ? '' : 'border-box';
      style.width =
        next === null
          ? ''
          : `${next + parseFloat(padding.paddingLeft) + parseFloat(padding.paddingRight)}px`;
    },
    width,
  );
}

/**
 * What does not fit in `list`, empty when all does: cells that are not under the head's, that
 * wrapped or reach out of the list; a mark or mod outside its cell; and, in the row of
 * `addFullestRow`, a name that shows less than 8 of its letters (`whole`: less than all).
 */
export function misfits(page: Page, list: string, options = { whole: false }): Promise<string[]> {
  return page.$eval(
    list,
    (element, { whole, fullest }) => {
      const found: string[] = [];
      const box = (node: Element): DOMRect => node.getBoundingClientRect();
      // Half a pixel for the rounding of the layout's fractions.
      const past = (a: number, b: number): boolean => a > b + 0.5;
      const apart = (a: number, b: number): boolean => past(a, b) || past(b, a);
      const [head, ...rows] = [...element.children];
      if (rows.length === 0) return ['no rows'];
      rows.forEach((row, index) => {
        const say = (what: string): number => found.push(`row ${index + 1}: ${what}`);
        let left = -Infinity;
        [...head!.children].forEach((cell, c) => {
          const under = row.children[c]!;
          const [a, b] = [box(cell), box(under)];
          if (apart(a.left, b.left) || apart(a.right, b.right)) {
            say(`cell ${c + 1} at ${b.left}–${b.right} under ${a.left}–${a.right}`);
          }
          if (under.getClientRects().length === 0) return;
          if (b.left < left) say(`cell ${c + 1} wrapped`);
          left = b.left;
          if (past(b.right, box(element).right)) say(`cell ${c + 1} reaches out of the list`);
        });
        const inside = (selector: string, cell: string): void => {
          for (const node of row.querySelectorAll(selector)) {
            const out = past(box(node).right, box(row.querySelector(cell)!).right);
            if (node.getClientRects().length > 0 && out) say(`${node.textContent} leaves its cell`);
          }
        };
        inside('.failed-note', '.replay-row__player');
        inside('.mod', '.mods');
        const name = row.querySelector('.pl')!;
        const cut = name.scrollWidth > name.clientWidth;
        const place = row.querySelector('.leaderboard__place');
        if (place !== null && box(name).top >= box(place).bottom)
          say('the name is under the place');
        const country = row.querySelector('.leaderboard__country');
        const shown = country !== null && box(country).top < box(country.parentElement!).bottom - 1;
        if (shown && cut) say('the country stands beside a cut name');
        if (!row.hasAttribute(fullest)) return;
        // 8 of the 15 letters and the ellipsis: 9 letters' width.
        const least = whole ? name.scrollWidth : (name.scrollWidth * 9) / 15;
        if (name.clientWidth < Math.floor(least)) {
          say(`the name has ${name.clientWidth} of ${name.scrollWidth} px`);
        }
      });
      return found;
    },
    { whole: options.whole, fullest: FULLEST },
  );
}
