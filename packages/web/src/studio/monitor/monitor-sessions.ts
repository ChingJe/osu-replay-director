/**
 * The drags of the monitor as sessions: what a press on a clip, on the shared box of several, or
 * on a group's box turns into as the pointer moves. A session is made when the pointer goes down
 * (from the layers as they were then) and asked for its edit at every move; every edit is worked
 * out from where the drag began, not from the one before, so that a drag ends where the pointer
 * is however many moves it made. Pure, in reference pixels.
 */

import type { LayoutRect } from '@ord/core';
import { TRANSFORM_LIMITS } from '@ord/core/edit';
import type { TimelineEdit, Vec2 } from '@ord/core/edit';
import { CORNERS, factorOf, movedBy, opposite, scaledTo, tidy } from './monitor-gesture.ts';
import type { Corner } from './monitor-gesture.ts';
import { boundsOf } from './monitor-pick.ts';
import type { PickTarget, Point } from './monitor-pick.ts';
import { snapLines, snapMove } from '../../geometry/snapping.ts';
import type { Guide, SnapLines } from '../../geometry/snapping.ts';

export interface DragSession {
  /** The name of the history step the drag makes. */
  readonly label: string;
  /** The edit for the pointer at `pointer`, and the lines the drag snapped to (none when `snap` is off). */
  edit(pointer: Point, snap: boolean): { edit: TimelineEdit; guides: Guide[] };
}

/** A scale is kept to four decimals: the pointer's float is no information. */
const SCALE_DECIMALS = 4;

/** The lines of the frame, the safe areas and the boxes of the layers not in `except`. */
function linesAround(targets: readonly PickTarget[], except: ReadonlySet<string>): SnapLines {
  const others: LayoutRect[] = [];
  for (const target of targets) {
    if (except.has(target.clipId)) continue;
    const bounds = boundsOf([target.quad]);
    if (bounds !== null) others.push(bounds);
  }
  return snapLines(others);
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
): DragSession | null {
  const chosen = new Set(ids);
  const dragged = targets.filter((target) => chosen.has(target.clipId));
  const bounds = boundsOf(dragged.map((target) => target.quad));
  if (bounds === null) return null;
  // Only the clips on the picture now: the edit refuses a clip the playhead is not on.
  const here = dragged.map((target) => target.clipId);
  const lines = linesAround(targets, chosen);
  return {
    label: `Move ${describe(targets, here)}`,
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
  const lines = linesAround(targets, chosen);
  return {
    label: `Scale ${describe(targets, here)}`,
    edit(pointer, snap) {
      const { factor, guides } = scaledTo(
        anchor,
        grabbed,
        factorOf(anchor, from, pointer),
        snap ? lines : null,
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

/** What the group box's drags know of the group. */
export interface GroupDrag {
  readonly id: string;
  readonly name: string;
  /** The group's position and scale at the playhead, as the project has them. */
  readonly position: Vec2;
  readonly scale: number;
  readonly rotation: number;
  /** The pivot itself, in the picture the members are drawn in before the group's position. */
  readonly base: Point;
  /** Whether the pivot is fixed (the cross can be dragged) and not the members' centre. */
  readonly fixed: boolean;
  /** Where its pivot is drawn: the pivot moved by the group's position. */
  readonly pivot: Point;
}

/** Drags the group's position by the pointer's move from `from`, its members' box snapping. */
export function moveGroup(
  group: GroupDrag,
  members: readonly PickTarget[],
  targets: readonly PickTarget[],
  at: number,
  from: Point,
): DragSession | null {
  const bounds = boundsOf(members.map((target) => target.quad));
  if (bounds === null) return null;
  const lines = linesAround(targets, new Set(members.map((target) => target.clipId)));
  return {
    label: `Move group ${group.name}`,
    edit(pointer, snap) {
      const { delta, guides } = movedBy(
        bounds,
        { x: pointer.x - from.x, y: pointer.y - from.y },
        snap ? lines : null,
      );
      const value: Vec2 = [group.position[0] + delta.x, group.position[1] + delta.y];
      return {
        edit: { op: 'setGroupProperty', group: group.id, property: 'position', at, value },
        guides,
      };
    },
  };
}

/** Scales the group by dragging a corner of its box from `from`, about its pivot. */
export function scaleGroup(group: GroupDrag, at: number, from: Point): DragSession {
  return {
    label: `Scale group ${group.name}`,
    edit(pointer) {
      const factor = factorOf(group.pivot, from, pointer);
      const value = Math.min(
        TRANSFORM_LIMITS.scale.max,
        Math.max(TRANSFORM_LIMITS.scale.min, group.scale * factor),
      );
      const edit: TimelineEdit = {
        op: 'setGroupProperty',
        group: group.id,
        property: 'scale',
        at,
        value: tidy(value, SCALE_DECIMALS),
      };
      return { edit, guides: [] };
    },
  };
}

/**
 * Drags the fixed pivot of the group: the cross follows the pointer (snapping to the frame's
 * centre and the members' boxes), and the pivot is the point of the group's own picture that
 * lands there. The group's position moves with it (the edit does that), so the members stay
 * where they are. Null when the pivot is not fixed.
 */
export function movePivot(
  group: GroupDrag,
  members: readonly PickTarget[],
  at: number,
  from: Point,
): DragSession | null {
  if (!group.fixed) return null;
  const lines = linesAround(members, new Set());
  // The group maps its own point q to pivot + position + M (q - pivot): the point under the cross is the one the pointer is on.
  const radians = (group.rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    label: `Move the pivot of ${group.name}`,
    edit(pointer, snap) {
      const target = {
        x: group.pivot.x + pointer.x - from.x,
        y: group.pivot.y + pointer.y - from.y,
      };
      const snapped = snap
        ? snapMove({ ...target, width: 0, height: 0 }, lines)
        : { rect: { ...target, width: 0, height: 0 }, guides: [] };
      const dx = snapped.rect.x - group.pivot.x;
      const dy = snapped.rect.y - group.pivot.y;
      const pivot: Vec2 = [
        tidy(group.base.x + (cos * dx + sin * dy) / group.scale),
        tidy(group.base.y + (cos * dy - sin * dx) / group.scale),
      ];
      return { edit: { op: 'groupPivot', group: group.id, at, pivot }, guides: snapped.guides };
    },
  };
}
