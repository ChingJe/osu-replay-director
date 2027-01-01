import type { TextMeasurer, TextRun } from './text-measure.ts';

const STEPS = 10;

/** The narrowest width, up to `width`, that breaks `run` into no more lines than `width` does. */
export function balancedWidth(measurer: TextMeasurer, run: TextRun, width: number): number {
  const linesAt = (wrapWidth: number): number =>
    measurer.measure({ ...run, wrapWidth }).lines.length;
  const count = linesAt(width);
  if (count < 2) return width;
  const longest = Math.max(
    ...run.text
      .split(/\s+/)
      .map((word) => measurer.measure({ ...run, text: word, tabular: false }).width),
  );
  // A word that is already broken at `width` may be broken anywhere; others stay whole.
  let low = longest <= width ? longest : 0;
  let high = width;
  for (let step = 0; step < STEPS; step++) {
    const middle = (low + high) / 2;
    if (middle > 0 && linesAt(middle) <= count) high = middle;
    else low = middle;
  }
  return high;
}
