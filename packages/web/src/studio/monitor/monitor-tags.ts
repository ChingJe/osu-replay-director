/**
 * Where the name tag of an outlined box is drawn. It sits above the box; a box at the top of the
 * picture, or one larger than the monitor's area, would put it outside what the monitor shows, so
 * it goes inside the box's upper edge, and is then pulled within the area on both axes.
 */

/** The space kept between a tag and the edge of the area, CSS pixels. */
const MARGIN = 2;

/**
 * Keeps `tag` (a child of an outlined box, already in the page) within `area`, the monitor's
 * rectangle on the screen. `degrees`: how far the box is turned; its tag turns with it, so the
 * move that pulls the tag into the area is worked out on the screen and given in the box's own axes.
 */
export function keepTagInView(tag: HTMLElement, area: DOMRect, degrees: number): void {
  // Back to where the styles put it: above the box's upper left corner.
  tag.style.top = '';
  tag.style.bottom = '';
  tag.style.translate = '';
  let rect = tag.getBoundingClientRect();
  if (rect.height > 0 && rect.top < area.top + MARGIN) {
    // Not above the box then, but inside its upper edge.
    tag.style.bottom = 'auto';
    tag.style.top = '4px';
    rect = tag.getBoundingClientRect();
  }
  const shiftX =
    Math.max(0, area.left + MARGIN - rect.left) - Math.max(0, rect.right - (area.right - MARGIN));
  const shiftY =
    Math.max(0, area.top + MARGIN - rect.top) - Math.max(0, rect.bottom - (area.bottom - MARGIN));
  if (shiftX === 0 && shiftY === 0) return;
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  tag.style.translate = `${cos * shiftX + sin * shiftY}px ${cos * shiftY - sin * shiftX}px`;
}

/** The angle of a box placed by `placeQuad`: the degrees of its `rotate()`, 0 for none. */
export function turnOfBox(node: HTMLElement): number {
  const match = /rotate\((-?[\d.e+-]+)deg\)/.exec(node.style.transform);
  return match === null ? 0 : Number(match[1]);
}
