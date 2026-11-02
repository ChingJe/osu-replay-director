/**
 * Which of the toolbar's buttons move into the "⋯" menu when the line is too narrow: the less used
 * go first, one at a time, until what is left fits.
 */

/**
 * The indexes of the buttons to hide, by their `orders` (the button with the lowest order goes
 * first; the order of a button that never goes is 0 and it is skipped). `fits` says whether the
 * line fits with the buttons `hidden`; none are hidden when it fits with none.
 */
export function hideUntilFits(
  orders: readonly number[],
  fits: (hidden: ReadonlySet<number>) => boolean,
): Set<number> {
  const hidden = new Set<number>();
  if (fits(hidden)) return hidden;
  const queue = orders
    .map((order, index) => ({ order, index }))
    .filter((entry) => entry.order > 0)
    .sort((a, b) => a.order - b.order);
  for (const { index } of queue) {
    if (fits(hidden)) break;
    hidden.add(index);
  }
  return hidden;
}
