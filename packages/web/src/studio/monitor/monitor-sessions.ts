/**
 * The drags of the monitor as sessions: what a press on a clip or on the shared box of several
 * turns into as the pointer moves. A session is made when the pointer goes down
 * (from the layers as they were then) and asked for its edit at every move; every edit is worked
 * out from where the drag began, not from the one before, so that a drag ends where the pointer
 * is however many moves it made. Pure, in reference pixels; `frame` is the lines of the
 * video's frame and its safe areas (`frameLines`).
 */

import type { LayoutRect } from '@ord/core';
import type { TimelineEdit, Vec2 } from '@ord/core/edit';
import { CORNERS, factorOf, movedBy, opposite, scaledTo, tidy } from './monitor-gesture.ts';
import type { Corner } from './monitor-gesture.ts';
import { boundsOf } from './monitor-pick.ts';
import type { PickTarget, Point } from './monitor-pick.ts';
import { apply } from '../../geometry/affine.ts';
import { SNAP_DISTANCE, snapLines, snapMove } from '../../geometry/snapping.ts';
import type { Guide, Reach, SnapLines } from '../../geometry/snapping.ts';

export interface DragSession {
  /** The name of the history step the drag makes. */
  readonly label: string;
  /** The edit for the pointer at `pointer`, and the lines the drag snapped to (none when `snap` is off). */
  edit(pointer: Point, snap: boolean): { edit: TimelineEdit; guides: Guide[] };
}

/** A scale is kept to four decimals: the pointer's float is no information. */
const SCALE_DECIMALS = 4;

/** The lines of the frame and of the boxes of the layers not in `except`. */
function linesAround(
  targets: readonly PickTarget[],
  except: ReadonlySet<string>,
  frame: SnapLines,
): SnapLines {
  const others: LayoutRect[] = [];
  for (const target of targets) {
    if (except.has(target.clipId)) continue;
    const bounds = boundsOf([target.quad]);
    if (bounds !== null) others.push(bounds);
  }
  return snapLines(others, frame);
}

function describe(targets: readonly PickTarget[], ids: readonly string[]): string {
  const first = targets.find((target) => target.clipId === ids[0]);
  return ids.length === 1 && first !== undefined ? first.name : `${ids.length} items`;
}

/** Drags the clips `ids` (the layers `targets` of the frame) by the pointer's move from `from`. */
export function moveClips(
  targets: readonly PickTarget[],
  ids: readonly string[],
  at: number,
  from: Point,
  frame: SnapLines,
): DragSession | null {
  const chosen = new Set(ids);
  const dragged = targets.filter((target) => chosen.has(target.clipId));
  const bounds = boundsOf(dragged.map((target) => target.quad));
  if (bounds === null) return null;
  // Only the clips on the picture now: the edit refuses a clip the playhead is not on.
  const here = dragged.map((target) => target.clipId);
  const lines = linesAround(targets, chosen, frame);
  return {
    label: `Position of ${describe(targets, here)}`,
    edit(pointer, snap) {
      const { delta, guides } = movedBy(
        bounds,
        { x: pointer.x - from.x, y: pointer.y - from.y },
        snap ? lines : null,
      );
      const drag = { kind: 'move', delta: [delta.x, delta.y] satisfies Vec2 } as const;
      return { edit: { op: 'monitorDrag', clips: [...here], at, drag }, guides };
    },
  };
}

/** The corner of `bounds`, or of the turned box of a single clip, that `corner` names. */
function cornerOf(corner: Corner, quad: readonly Point[]): Point {
  return quad[CORNERS.indexOf(corner)]!;
}

/**
 * Scales the clips `ids` by dragging a corner from `from`: one clip about the corner across its
 * box, several about the centre of their shared box.
 */
export function scaleClips(
  targets: readonly PickTarget[],
  ids: readonly string[],
  at: number,
  corner: Corner,
  from: Point,
  frame: SnapLines,
): DragSession | null {
  const chosen = new Set(ids);
  const dragged = targets.filter((target) => chosen.has(target.clipId));
  const bounds = boundsOf(dragged.map((target) => target.quad));
  if (bounds === null) return null;
  const single = dragged.length === 1 ? dragged[0]! : null;
  const shared = [
    { x: bounds.x, y: bounds.y },
    { x: bounds.x + bounds.width, y: bounds.y },
    { x: bounds.x + bounds.width, y: bounds.y + bounds.height },
    { x: bounds.x, y: bounds.y + bounds.height },
  ];
  const quad = single === null ? shared : single.quad;
  const anchor =
    single === null
      ? { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
      : cornerOf(opposite(corner), quad);
  const grabbed = cornerOf(corner, quad);
  const here = dragged.map((target) => target.clipId);
  const lines = linesAround(targets, chosen, frame);
  return {
    label: `Scale ${describe(targets, here)}`,
    edit(pointer, snap) {
      const { factor, guides } = scaledTo(
        anchor,
        grabbed,
        factorOf(anchor, from, pointer),
        snap ? lines : null,
        bounds,
      );
      const drag = {
        kind: 'scale',
        factor: tidy(factor, SCALE_DECIMALS),
        anchor: [anchor.x, anchor.y] satisfies Vec2,
      } as const;
      return { edit: { op: 'monitorDrag', clips: [...here], at, drag }, guides };
    },
  };
}

/**
 * Sizes the element clip `id` by dragging the bottom-right corner of its box from `from`: the
 * pointer's move is taken along the box's own sides (through the clip's scale and turn). The edit
 * keeps the box's top-left corner where it is drawn, so for a box that is free to stretch the
 * grabbed corner follows the pointer, whatever the scale and turn; it snaps to the lines of the
 * frame and the other boxes (a box that keeps its proportions takes the move along its diagonal).
 * Null for a layer that has no box of its own to size or is flattened to nothing.
 */
export function sizeClip(
  targets: readonly PickTarget[],
  id: string,
  at: number,
  from: Point,
  frame: SnapLines,
): DragSession | null {
  const target = targets.find((entry) => entry.clipId === id);
  if (target === undefined || target.kind !== 'element' || target.inverse === null) return null;
  const { box, map, inverse } = target;
  const corner = apply(map, [box.x + box.width, box.y + box.height]);
  const lines = linesAround(targets, new Set([id]), frame);
  /** How far down the whole box goes while its corner is at `x`, `y`. */
  const reachOf = ({ x, y }: Point): Reach => {
    const [right, bottom] = apply(inverse, [x, y]);
    const down = [box.x, right].flatMap((px) =>
      [box.y, bottom].map((py) => apply(map, [px, py])[1]),
    );
    return { top: Math.min(...down), bottom: Math.max(...down) };
  };
  return {
    label: `Size of ${target.name}`,
    edit(pointer, snap) {
      let goes = { x: corner[0] + (pointer.x - from.x), y: corner[1] + (pointer.y - from.y) };
      let guides: Guide[] = [];
      if (snap) {
        const snapped = snapMove({ ...goes, width: 0, height: 0 }, lines, SNAP_DISTANCE, reachOf);
        goes = { x: tidy(snapped.rect.x), y: tidy(snapped.rect.y) };
        guides = snapped.guides;
      }
      // Along the box's own sides: the same corner, before and after, through the way back.
      const was = apply(inverse, corner);
      const now = apply(inverse, [goes.x, goes.y]);
      const drag = {
        kind: 'size',
        delta: [tidy(now[0] - was[0]), tidy(now[1] - was[1])] satisfies Vec2,
      } as const;
      return { edit: { op: 'monitorDrag', clips: [id], at, drag }, guides };
    },
  };
}
