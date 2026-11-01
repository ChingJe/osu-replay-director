/**
 * The pure parts of the "Media offline" card: how a file's name is cut to fit it, and where its
 * stripes run.
 */

/** Distance between stripes along an axis, reference pixels. */
const STRIPE_GAP = 48;

/** The longest file name drawn, characters; a longer one is cut in the middle. */
export const MAX_NAME_CHARS = 36;
/** `name` cut in the middle with `…` to at most `max` characters (whole characters, not code units). */
export function middleEllipsis(name: string, max: number = MAX_NAME_CHARS): string {
  const characters = [...name];
  if (characters.length <= max) return name;
  const keep = max - 1;
  const head = Math.ceil(keep / 2);
  const tail = keep - head;
  return `${characters.slice(0, head).join('')}…${characters.slice(characters.length - tail).join('')}`;
}

/**
 * The end points of the diagonal stripes (running down and to the right) of a `width` × `height`
 * box, each clipped to the box: the lines `y − x = k·STRIPE_GAP`.
 */
export function stripeSegments(
  width: number,
  height: number,
): [[number, number], [number, number]][] {
  const segments: [[number, number], [number, number]][] = [];
  const first = Math.ceil(-width / STRIPE_GAP);
  const last = Math.floor(height / STRIPE_GAP);
  for (let k = first; k <= last; k++) {
    const offset = k * STRIPE_GAP;
    // y = x + offset, within 0 ≤ x ≤ width and 0 ≤ y ≤ height.
    const x0 = Math.max(0, -offset);
    const x1 = Math.min(width, height - offset);
    if (x1 > x0)
      segments.push([
        [x0, x0 + offset],
        [x1, x1 + offset],
      ]);
  }
  return segments;
}
