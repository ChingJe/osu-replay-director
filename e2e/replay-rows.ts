// Measurements of the detail panel's lists of replays (`.replay-rows`).
import type { Page } from 'playwright';

/** The cells of the rows of `list` that do not stand where the head's cell above them does. */
export function misplacedCells(page: Page, list: string): Promise<string[]> {
  return page.$eval(list, (element) => {
    const [head, ...rows] = [...element.children];
    if (rows.length === 0) return ['no rows'];
    return rows.flatMap((row, r) =>
      [...head!.children].flatMap((cell, c) => {
        const under = row.children[c]!;
        const a = cell.getBoundingClientRect();
        const b = under.getBoundingClientRect();
        // Half a pixel for the rounding of the layout's fractions.
        const apart = Math.abs(a.left - b.left) > 0.5 || Math.abs(a.right - b.right) > 0.5;
        return apart
          ? [`row ${r + 1}, cell ${c + 1}: ${b.left}–${b.right} under ${a.left}–${a.right}`]
          : [];
      }),
    );
  });
}
