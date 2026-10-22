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

/**
 * The items of `count` that are in view for `scrollTop` and `viewportHeight`, plus `overscan`
 * whole rows before and after (clamped to the list). Negative or too large `scrollTop` is
 * clamped.
 */
export function visibleRange(
  _count: number,
  _geometry: ListGeometry,
  _scrollTop: number,
  _viewportHeight: number,
  _overscan: number,
): VisibleRange {
  throw new Error('not implemented');
}

/**
 * The scroll position that brings item `index` fully into view with the least movement from
 * `scrollTop` (unchanged when it already is), for keyboard selection and keeping the selected
 * set in view after the filter changes.
 */
export function scrollToReveal(
  _index: number,
  _geometry: ListGeometry,
  _scrollTop: number,
  _viewportHeight: number,
): number {
  throw new Error('not implemented');
}
