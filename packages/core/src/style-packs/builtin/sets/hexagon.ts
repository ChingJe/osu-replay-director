/** The outline of a pointed bar of the cut sets: a hexagon with a point at each end. */

/**
 * The points of a hexagon `width` wide (a number or an expression) and `height` high (a number or
 * one name or number of an expression), the points at its two ends `tip` deep.
 */
export function hexagon(
  width: string,
  height: number | string,
  tip: number | string,
): (number | string)[][] {
  const half = typeof height === 'number' ? height / 2 : `${height} / 2`;
  return [
    [0, half],
    [tip, 0],
    [`(${width}) - ${tip}`, 0],
    [width, half],
    [`(${width}) - ${tip}`, height],
    [tip, height],
  ];
}
