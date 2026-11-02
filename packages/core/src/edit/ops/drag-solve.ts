/**
 * Where the members of a group have to be, by their own values, for the pointer to hold them
 * where it put them on the picture.
 *
 * A member's centre `c` is drawn at `D = P + shift + M (c − P)` (`M` the group's scale and turn,
 * `P` its pivot), so a member dragged to `D` needs `c = P + M⁻¹ (D − shift − P)`. When the pivot
 * is the centre of the members' union, it depends on where the dragged members end up: a fixed
 * point of `P = centre of union(boxes(P))`. Each box edge of the union is the edge of one member,
 * and a dragged member's edge is affine in `P`, so choosing which member decides each of the four
 * edges makes `P` the solution of a 2 × 2 linear system. Every choice is tried and the solutions
 * that really have those members as the edges are the fixed points; of those the one nearest the
 * pivot when the drag began is taken. When there is none (or too many dragged members for the
 * choices to be tried) the pivot stays where it was, and the result is approximate.
 */

import type { Vec2 } from '../edit-timeline.ts';
import { pivotOf } from './group-members.ts';
import type { OwnBox } from './group-members.ts';
import { undoTurn } from './similarity.ts';
import type { Turn } from './similarity.ts';

/** Most dragged members of one group whose edges are tried in every combination (`(m + 1)⁴`). */
export const MAX_SOLVED_MEMBERS = 8;

/** How far a candidate pivot may be from the pivot of the boxes it gives (reference pixels). */
const CONSISTENT = 1e-8;
/** A system whose determinant is smaller has no single solution. */
const DEGENERATE = 1e-9;

/** A dragged member of a group. */
export interface DraggedMember {
  /** Where the member should be drawn: its centre on the picture. */
  target: Vec2;
  /** Half the width and height of its own box, at the own scale it will have. */
  half: Vec2;
  /** Whether it is one of the members the pivot is the centre of. */
  inUnion: boolean;
  /**
   * Where the centre of its box in the union is from `target` (its own scale holds still at the
   * target): not zero for a layer that scales about another point than the centre of the box the
   * pivot counts it by. Zero when absent.
   */
  unionShift?: Vec2;
}

export interface GroupDrag {
  members: readonly DraggedMember[];
  /** The own boxes of the members that are not dragged (those the pivot is the centre of). */
  others: readonly OwnBox[];
  /** The group's fixed pivot, or null for the centre of the members. */
  fixed: Readonly<Vec2> | null;
  /** The pivot when the drag began. */
  start: Readonly<Vec2>;
  /** The group's position and its scale and turn, at the time of the drag. */
  shift: Readonly<Vec2>;
  turn: Readonly<Turn>;
}

/** The centres (by the members' own values) that put the members at their targets. */
export interface GroupDragSolution {
  centres: Vec2[];
  /** False when the pivot was kept where it was: the picture is then a little off once it moves. */
  exact: boolean;
}

function centresFor(drag: GroupDrag, pivot: Readonly<Vec2>): Vec2[] {
  return drag.members.map((member) => {
    const back = undoTurn(drag.turn, [
      member.target[0] - drag.shift[0] - pivot[0],
      member.target[1] - drag.shift[1] - pivot[1],
    ]);
    return [pivot[0] + back[0], pivot[1] + back[1]];
  });
}

/** The pivot of the union of the other members and the dragged ones put at `centres`. */
function unionPivot(drag: GroupDrag, centres: readonly Vec2[]): Vec2 {
  const boxes: OwnBox[] = [...drag.others];
  drag.members.forEach((member, index) => {
    if (!member.inUnion) return;
    const [dx, dy] = member.unionShift ?? [0, 0];
    const x = centres[index]![0] + dx;
    const y = centres[index]![1] + dy;
    boxes.push({
      left: x - member.half[0],
      right: x + member.half[0],
      top: y - member.half[1],
      bottom: y + member.half[1],
    });
  });
  return pivotOf(boxes);
}

/** Every pivot that is the centre of its own union, by trying which member decides each edge. */
function fixedPoints(drag: GroupDrag, union: readonly number[]): Vec2[] {
  const { turn } = drag;
  // c_i(P) = A P + b_i, with A = I − M⁻¹ and b_i = M⁻¹ (target_i − shift).
  const inverse = undoTurn(turn, [1, 0]);
  const inverseSide = undoTurn(turn, [0, 1]);
  const a = [
    [1 - inverse[0], -inverseSide[0]],
    [-inverse[1], 1 - inverseSide[1]],
  ] as const;
  const b = drag.members.map((member) =>
    undoTurn(turn, [member.target[0] - drag.shift[0], member.target[1] - drag.shift[1]]),
  );
  const others = extentsOf(drag.others);
  // The source of an edge: -1 is the other members', else a dragged member (index in `members`).
  const sources = [...(others === null ? [] : [-1]), ...union];
  const offsetOf = (source: number, axis: 0 | 1, side: -1 | 1): number => {
    if (source >= 0) {
      const member = drag.members[source]!;
      return b[source]![axis]! + (member.unionShift?.[axis] ?? 0) + side * member.half[axis]!;
    }
    if (axis === 0) return side < 0 ? others!.left : others!.right;
    return side < 0 ? others!.top : others!.bottom;
  };
  const weight = (source: number): number => (source < 0 ? 0 : 1);
  const found: Vec2[] = [];
  for (const left of sources) {
    for (const right of sources) {
      for (const top of sources) {
        for (const bottom of sources) {
          const wx = (weight(left) + weight(right)) / 2;
          const wy = (weight(top) + weight(bottom)) / 2;
          const hx = (offsetOf(left, 0, -1) + offsetOf(right, 0, 1)) / 2;
          const hy = (offsetOf(top, 1, -1) + offsetOf(bottom, 1, 1)) / 2;
          const q00 = 1 - wx * a[0][0];
          const q01 = -wx * a[0][1];
          const q10 = -wy * a[1][0];
          const q11 = 1 - wy * a[1][1];
          const det = q00 * q11 - q01 * q10;
          if (Math.abs(det) < DEGENERATE) continue;
          const pivot: Vec2 = [(hx * q11 - q01 * hy) / det, (q00 * hy - q10 * hx) / det];
          const centres = drag.members.map((_, i): Vec2 => [
            a[0][0] * pivot[0] + a[0][1] * pivot[1] + b[i]![0]!,
            a[1][0] * pivot[0] + a[1][1] * pivot[1] + b[i]![1]!,
          ]);
          const actual = unionPivot(drag, centres);
          if (
            Math.max(Math.abs(actual[0] - pivot[0]), Math.abs(actual[1] - pivot[1])) <= CONSISTENT
          ) {
            found.push(pivot);
          }
        }
      }
    }
  }
  return found;
}

/** The extremes of some boxes, or null for none. */
function extentsOf(boxes: readonly OwnBox[]): OwnBox | null {
  if (boxes.length === 0) return null;
  return {
    left: Math.min(...boxes.map((box) => box.left)),
    right: Math.max(...boxes.map((box) => box.right)),
    top: Math.min(...boxes.map((box) => box.top)),
    bottom: Math.max(...boxes.map((box) => box.bottom)),
  };
}

export function solveGroupDrag(drag: GroupDrag): GroupDragSolution {
  if (drag.fixed !== null) return { centres: centresFor(drag, drag.fixed), exact: true };
  const union = drag.members.flatMap((member, index) => (member.inUnion ? [index] : []));
  if (union.length === 0) {
    // The pivot does not depend on the dragged members.
    return { centres: centresFor(drag, pivotOf(drag.others)), exact: true };
  }
  if (union.length <= MAX_SOLVED_MEMBERS) {
    let best: Vec2 | null = null;
    let nearest = Number.POSITIVE_INFINITY;
    for (const pivot of fixedPoints(drag, union)) {
      const distance = (pivot[0] - drag.start[0]) ** 2 + (pivot[1] - drag.start[1]) ** 2;
      if (distance < nearest) {
        nearest = distance;
        best = pivot;
      }
    }
    if (best !== null) return { centres: centresFor(drag, best), exact: true };
  }
  return { centres: centresFor(drag, drag.start), exact: false };
}
