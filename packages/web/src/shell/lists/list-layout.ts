/**
 * Where the items of the virtually scrolled lists go: the three list styles (rows, banners,
 * grid) and the replays table differ only in a few metrics, which the stylesheets give as custom
 * properties and this module turns into the library model's `ListGeometry` and item boxes.
 * Pure.
 */

import { scrollToReveal, visibleRange } from '../../library/virtual-list.ts';
import type { ListGeometry, VisibleRange } from '../../library/virtual-list.ts';

/** A list's metrics in CSS pixels, read from its stylesheet (see `readListMetrics`). */
export interface ListMetrics {
  /** Every row's height; ignored when `aspect` is set. */
  readonly rowHeight: number;
  readonly gap: number;
  readonly paddingTop: number;
  readonly paddingBottom: number;
  /** Extra space before the first and after the last row, as a fraction of the viewport. */
  readonly paddingTopRatio: number;
  readonly paddingBottomRatio: number;
  /** Space on the left and the right of the rows. */
  readonly paddingX: number;
  /** The grid's narrowest column; 0 for one column. */
  readonly minColumnWidth: number;
  /** The grid's cards are this many times as tall as they are wide; 0 for a fixed height. */
  readonly aspect: number;
}

/** The custom properties `readListMetrics` reads, with the metric each sets. */
export const LIST_METRIC_PROPERTIES: Readonly<Record<keyof ListMetrics, `--${string}`>> = {
  rowHeight: '--vl-row-height',
  gap: '--vl-gap',
  paddingTop: '--vl-pad-top',
  paddingBottom: '--vl-pad-bottom',
  paddingTopRatio: '--vl-pad-top-ratio',
  paddingBottomRatio: '--vl-pad-bottom-ratio',
  paddingX: '--vl-pad-x',
  minColumnWidth: '--vl-min-column',
  aspect: '--vl-aspect',
};

/** The metrics of a computed style; a missing or unreadable property counts as 0 (row height 1). */
export function readListMetrics(style: { getPropertyValue(name: string): string }): ListMetrics {
  const read = (key: keyof ListMetrics): number => {
    const value = Number.parseFloat(style.getPropertyValue(LIST_METRIC_PROPERTIES[key]));
    return Number.isFinite(value) ? value : 0;
  };
  return {
    rowHeight: Math.max(1, read('rowHeight')),
    gap: read('gap'),
    paddingTop: read('paddingTop'),
    paddingBottom: read('paddingBottom'),
    paddingTopRatio: read('paddingTopRatio'),
    paddingBottomRatio: read('paddingBottomRatio'),
    paddingX: read('paddingX'),
    minColumnWidth: read('minColumnWidth'),
    aspect: read('aspect'),
  };
}

/** A list laid out for a width and a viewport height. */
export interface ListLayout {
  readonly geometry: ListGeometry;
  readonly columnWidth: number;
  readonly paddingX: number;
}

/** Lays a list out in `width` × `viewportHeight` (the scroll area's inner size). */
export function listLayout(
  metrics: ListMetrics,
  width: number,
  viewportHeight: number,
): ListLayout {
  const inner = Math.max(1, width - 2 * metrics.paddingX);
  const columns =
    metrics.minColumnWidth > 0
      ? Math.max(1, Math.floor((inner + metrics.gap) / (metrics.minColumnWidth + metrics.gap)))
      : 1;
  const columnWidth = (inner - (columns - 1) * metrics.gap) / columns;
  const rowHeight =
    metrics.aspect > 0 ? Math.round(columnWidth * metrics.aspect) : metrics.rowHeight;
  const viewport = Math.max(0, viewportHeight);
  return {
    geometry: {
      columns,
      rowHeight: Math.max(1, rowHeight),
      // Rows overlap with a negative gap (theme A's banners); the arithmetic needs a pitch > 0.
      gap: Math.max(1 - rowHeight, metrics.gap),
      paddingTop: Math.round(metrics.paddingTop + metrics.paddingTopRatio * viewport),
      paddingBottom: Math.round(metrics.paddingBottom + metrics.paddingBottomRatio * viewport),
    },
    columnWidth,
    paddingX: metrics.paddingX,
  };
}

/** Where item `index` goes in the scroll area. */
export interface ItemBox {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

export function itemBox(index: number, layout: ListLayout): ItemBox {
  const { columns, rowHeight, gap, paddingTop } = layout.geometry;
  const row = Math.floor(index / columns);
  const column = index % columns;
  return {
    top: paddingTop + row * (rowHeight + gap),
    left: layout.paddingX + column * (layout.columnWidth + gap),
    width: layout.columnWidth,
    height: rowHeight,
  };
}

/** The items to render for a scroll position (the model's `visibleRange`, two rows of overscan). */
export function visibleItems(
  count: number,
  layout: ListLayout,
  scrollTop: number,
  viewportHeight: number,
): VisibleRange {
  return visibleRange(count, layout.geometry, scrollTop, viewportHeight, 2);
}

/**
 * The scroll position that shows item `index`: with `nearest`, the least movement that brings
 * it fully into view (the model's `scrollToReveal`); with `centre`, the item about 40 % down the
 * viewport (the banner list keeps its selection there), clamped to the list.
 */
export function revealScroll(
  index: number,
  layout: ListLayout,
  scrollTop: number,
  viewportHeight: number,
  count: number,
  mode: 'nearest' | 'centre',
): number {
  if (mode === 'nearest') return scrollToReveal(index, layout.geometry, scrollTop, viewportHeight);
  const box = itemBox(index, layout);
  const total = visibleItems(count, layout, 0, viewportHeight).totalHeight;
  const target = box.top + box.height / 2 - viewportHeight * 0.4;
  return Math.round(Math.min(Math.max(0, total - viewportHeight), Math.max(0, target)));
}

/**
 * How far right the arc pushes an item whose centre is `offset` px from the viewport's centre,
 * in a viewport of half height `half`: `(3 − √(9 − d²)) × half` with d = offset / half clamped
 * to −1…1, so the list curves gently like a carousel around its middle.
 */
export function arcOffset(offset: number, half: number): number {
  if (half <= 0) return 0;
  const d = Math.min(1, Math.max(-1, offset / half));
  return (3 - Math.sqrt(9 - d * d)) * half;
}
