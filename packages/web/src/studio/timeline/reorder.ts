/**
 * The drag of a track header's grip or a group row's grip in the track list: the tree drop. While
 * it lasts the status line says where the drop would go, the insertion line shows its place and
 * indent, and the folder it would join lights up; releasing makes one `moveTracks` edit.
 */

import type { TimelineEdit } from '@ord/core/edit';
import type { StudioState } from '../../project/studio-state.ts';
import { planDrop } from './drop-plan.ts';
import type { DropRow } from './drop-plan.ts';
import type { Drag } from './pointer.ts';
import type { ReorderMarks } from './view-model.ts';
import { GRIP_W } from './view.ts';

export interface ReorderHost {
  readonly state: StudioState;
  readonly grid: HTMLElement;
  readonly dropLine: HTMLElement;
  /** Sets what the drag marks in the track list (null: it is over) and draws the rows again. */
  mark(marks: ReorderMarks | null): void;
}

export function reorderDrag(
  host: ReorderHost,
  event: PointerEvent,
  id: string,
  isGroup: boolean,
): Drag {
  const { state, grid, dropLine } = host;
  const timeline = state.timeline;
  const kind: 'video' | 'audio' = isGroup
    ? timeline.groups.find((group) => group.id === id)!.kind
    : timeline.video.some((track) => track.id === id)
      ? 'video'
      : 'audio';
  const dragged = new Set<string>(
    isGroup
      ? [
          id,
          ...[...timeline.video, ...timeline.audio].filter((t) => t.group === id).map((t) => t.id),
        ]
      : [id],
  );
  const x0 = event.clientX;
  const y0 = event.clientY;
  let moved = false;
  /** What the rows were last marked with (null: not yet). */
  let marked: string | null = null;
  let edit: ReturnType<typeof planDrop>['edit'] = null;
  const rows = (): DropRow[] => {
    const result: DropRow[] = [];
    let lastId: string | null = null;
    for (const row of grid.querySelectorAll<HTMLElement>(
      '.tl-row[data-id], .tl-row[data-row="keys"]',
    )) {
      // The keyframe rows under a track or a group are part of its entry: it ends below them.
      if (row.dataset.row === 'keys') {
        const tail = result.at(-1);
        if (tail !== undefined && lastId === row.dataset.keyOf) {
          tail.bottom = row.getBoundingClientRect().bottom;
        }
        continue;
      }
      const isGroupRow = row.dataset.row === 'group';
      const rowKind = isGroupRow
        ? timeline.groups.find((group) => group.id === row.dataset.id)?.kind
        : timeline.video.some((t) => t.id === row.dataset.id)
          ? 'video'
          : 'audio';
      if (rowKind !== kind) {
        lastId = null;
        continue;
      }
      const box = row.getBoundingClientRect();
      lastId = row.dataset.id!;
      result.push({
        id: row.dataset.id!,
        kind: isGroupRow ? 'group' : 'track',
        group: isGroupRow ? null : row.dataset.groupOf || null,
        top: box.top,
        bottom: box.bottom,
      });
    }
    return result;
  };
  const aim = (ev: PointerEvent): void => {
    const headBox = grid.getBoundingClientRect();
    const plan = planDrop({
      timeline,
      kind,
      rows: rows(),
      dragged: { kind: isGroup ? 'group' : 'track', id },
      pointer: { x: ev.clientX, y: ev.clientY },
      gripX: headBox.left + GRIP_W,
    });
    edit = plan.edit;
    dropLine.hidden = plan.line === null;
    if (plan.line !== null) {
      dropLine.style.top = `${plan.line.y - headBox.top - 1}px`;
      dropLine.style.left = `${plan.line.indent ? GRIP_W : 0}px`;
      dropLine.dataset.indent = String(plan.line.indent);
    }
    // The marks are drawn with the rows, so a redraw while the pointer is held keeps them.
    // Only a change of the lit folder draws again (the dragged set is fixed for the drag).
    const key = plan.lit === null ? '' : `${plan.onto ? 'onto' : 'on'}:${plan.lit}`;
    if (key !== marked) {
      marked = key;
      host.mark({
        dragged,
        lit: plan.lit === null ? null : { id: plan.lit, onto: plan.onto },
      });
    }
    state.say(plan.text);
  };
  return {
    move: (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      moved = true;
      aim(ev);
    },
    finish: () => {
      host.mark(null);
      if (!moved) return false;
      if (edit === null) {
        // The line told where the drop would go; the drop is no change, and the line is not true now.
        state.say(null);
        return false;
      }
      state.edit(edit as TimelineEdit);
      return true;
    },
    cancel: () => {
      host.mark(null);
      state.say('Drag cancelled');
    },
  };
}
