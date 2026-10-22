/**
 * The arithmetic of the virtually scrolled lists: which items to render for a scroll position.
 * The three list styles (rows, banners, grid) differ only in their {@link ListGeometry}; the
 * view measures it from the theme and the list's width and renders `first` to `end`.
 *
 * Pure functions, no DOM.
 */

/**
 * How a list lays out its items, in CSS pixels. Items are laid out in rows of `columns`
 * (1 for rows and banners) with `gap` between rows, all rows `rowHeight` tall (a selected
 * banner that grows draws its extra height as an overlay, so the rows do not move).
 */
export interface ListGeometry {
  /** At least 1. */
  readonly columns: number;
  /** Greater than 0. */
  readonly rowHeight: number;
  /** Between rows, not after the last. */
  readonly gap: number;
  /** Space before the first row and after the last. */
  readonly paddingTop: number;
  readonly paddingBottom: number;
}

/** The items to render. */
export interface VisibleRange {
  /** Index of the first item to render (the first of its row). */
  readonly first: number;
  /** One past the last item to render; `first === end` when there are none. */
  readonly end: number;
  /** Where the first rendered row's top is, from the list's top. */
  readonly offsetTop: number;
  /** The whole list's height (padding included), for the scroll area. */
  readonly totalHeight: number;
}

/** The number of rows `count` items take. */
function rowCount(count: number, geometry: ListGeometry): number {
  return Math.ceil(Math.max(0, count) / Math.max(1, geometry.columns));
}

/** The height of `rows` rows with the gaps between them, without padding. */
function rowsHeight(rows: number, geometry: ListGeometry): number {
  return rows === 0 ? 0 : rows * geometry.rowHeight + (rows - 1) * geometry.gap;
}

/**
 * The items of `count` that are in view for `scrollTop` and `viewportHeight`, plus `overscan`
 * whole rows before and after (clamped to the list). Negative or too large `scrollTop` is
 * clamped.
 */
export function visibleRange(
  count: number,
  geometry: ListGeometry,
  scrollTop: number,
  viewportHeight: number,
  overscan: number,
): VisibleRange {
  const columns = Math.max(1, geometry.columns);
  const items = Math.max(0, count);
  const rows = rowCount(items, geometry);
  const totalHeight = geometry.paddingTop + rowsHeight(rows, geometry) + geometry.paddingBottom;
  const viewport = Math.max(0, viewportHeight);
  const top = Math.min(Math.max(0, scrollTop), Math.max(0, totalHeight - viewport));
  const pitch = geometry.rowHeight + geometry.gap;
  const extra = Math.max(0, Math.floor(overscan));

  // A row is in view when its bottom is below the viewport's top and its top above the
  // viewport's bottom; rows in the gaps or the padding are not.
  const firstInView = Math.floor((top - geometry.paddingTop - geometry.rowHeight) / pitch) + 1;
  const lastInView = Math.ceil((top + viewport - geometry.paddingTop) / pitch) - 1;
  const firstRow = Math.min(rows, Math.max(0, firstInView - extra));
  const lastRow = Math.min(rows - 1, Math.max(firstInView - 1, lastInView) + extra);

  const first = Math.min(items, firstRow * columns);
  const end = Math.max(first, Math.min(items, (lastRow + 1) * columns));
  return { first, end, offsetTop: geometry.paddingTop + firstRow * pitch, totalHeight };
}

/**
 * The scroll position that brings item `index` fully into view with the least movement from
 * `scrollTop` (unchanged when it already is), for keyboard selection and keeping the selected
 * set in view after the filter changes. A row taller than the viewport is aligned to its top.
 */
export function scrollToReveal(
  index: number,
  geometry: ListGeometry,
  scrollTop: number,
  viewportHeight: number,
): number {
  const row = Math.floor(Math.max(0, index) / Math.max(1, geometry.columns));
  const top = geometry.paddingTop + row * (geometry.rowHeight + geometry.gap);
  const bottom = top + geometry.rowHeight;
  if (top < scrollTop) return top;
  if (bottom > scrollTop + viewportHeight) return Math.min(top, bottom - viewportHeight);
  return scrollTop;
}
