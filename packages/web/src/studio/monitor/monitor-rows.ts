/**
 * Picking a row of a leaderboard on the monitor: the row a click is on, among the rows the
 * clip's style draws now (see `board-row-sites.ts`), in the same terms as a click in the inspector's
 * Rows list. Pure over the registered sites and the layer's placement.
 */

import type { RowId } from '@ord/core';
import { lookKey } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import { apply } from '../../geometry/affine.ts';
import { rowSites } from '../../render/pack/board-row-sites.ts';
import type { PickTarget, Point } from './monitor-pick.ts';

/** The row under a click and every row of the board in the order they are drawn, top to bottom. */
export interface RowPick {
  readonly id: RowId;
  readonly order: readonly RowId[];
}

/**
 * The row of `clip`'s leaderboard drawn at `point` (reference pixels) on its layer `target`; null
 * when the point is on none (or the clip draws no row now). Rows that overlap give the smallest.
 */
export function rowPickAt(
  clip: ElementClip | undefined,
  target: PickTarget,
  point: Point,
): RowPick | null {
  if (clip === undefined || clip.type !== 'leaderboard' || target.inverse === null) return null;
  const sites = rowSites(lookKey(clip));
  if (sites.length === 0) return null;
  const { box } = target;
  if (box.width <= 0 || box.height <= 0) return null;
  const [x, y] = apply(target.inverse, [point.x, point.y]);
  const fx = (x - box.x) / box.width;
  const fy = (y - box.y) / box.height;
  const under = sites
    .filter(
      (site) => fx >= site.x && fx <= site.x + site.w && fy >= site.y && fy <= site.y + site.h,
    )
    .sort((a, b) => a.w * a.h - b.w * b.h);
  if (under.length === 0) return null;
  const order = [...sites].sort((a, b) => a.y - b.y || a.x - b.x).map((site) => site.id);
  return { id: under[0]!.id, order: [...new Set(order)] };
}
