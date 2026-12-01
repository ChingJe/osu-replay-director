/**
 * Cutting a text to the longest start of it that fits, ended with an ellipsis: the search that
 * both a wrapped text (at its `maxHeight`) and a one-line text (at its floor, with
 * `overflow: "ellipsis"`) use.
 */

/** The largest count from 0 to `total` for which `fits` holds, given it holds up to some count and fails beyond it. */
export function largestFit(total: number, fits: (count: number) => boolean): number {
  let low = 0;
  let high = total;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The first `count` of `parts`, without the space the cut may leave at its end, and an ellipsis. */
export function endWithEllipsis(parts: readonly string[], count: number): string {
  return `${parts.slice(0, count).join('').trimEnd()}…`;
}

let segmenter: Intl.Segmenter | undefined;

/**
 * The characters of `text` as a reader sees them: a letter with its accents, an emoji with its
 * skin tone or a flag is one, so a cut never splits one.
 */
export function graphemes(text: string): string[] {
  segmenter ??= new Intl.Segmenter('en', { granularity: 'grapheme' });
  return Array.from(segmenter.segment(text), (part) => part.segment);
}
