/**
 * The drag of a track header's grip or a group row's grip in the track list: the tree drop. While
 * it lasts the status line says where the drop would go, the insertion line shows its place and
 * indent, and the folder it would join lights up; releasing makes one `moveTracks` edit.
 */

import type { TimelineEdit } from '@ord/core/edit';
import type { StudioState } from '../studio-state.ts';
import { planDrop } from './drop-plan.ts';
import type { DropRow } from './drop-plan.ts';
import type { Drag } from './pointer.ts';
import { GRIP_W } from './view.ts';

export interface ReorderHost {
  readonly state: StudioState;
  readonly grid: HTMLElement;
  readonly dropLine: HTMLElement;
}

export function reorderDrag(
  host: ReorderHost,
  event: PointerEvent,
  id: string,
  isGroup: boolean,
): Drag {
  const { state, grid, dropLine } = host;
  const unlight = (): void => {
    for (const row of grid.querySelectorAll('[data-lit]')) row.removeAttribute('data-lit');
  };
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
  for (const row of grid.querySelectorAll<HTMLElement>('.tl-row[data-id]')) {
    if (dragged.has(row.dataset.id!)) row.dataset.dragging = 'true';
  }
  const x0 = event.clientX;
  const y0 = event.clientY;
  let moved = false;
  let edit: ReturnType<typeof planDrop>['edit'] = null;
  const rows = (): DropRow[] => {
    const result: DropRow[] = [];
    for (const row of grid.querySelectorAll<HTMLElement>('.tl-row[data-id]')) {
      const isGroupRow = row.dataset.row === 'group';
      const rowKind = isGroupRow
        ? timeline.groups.find((group) => group.id === row.dataset.id)?.kind
        : timeline.video.some((t) => t.id === row.dataset.id)
          ? 'video'
          : 'audio';
      if (rowKind !== kind) continue;
      const box = row.getBoundingClientRect();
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
    unlight();
    if (plan.lit !== null) {
      for (const row of grid.querySelectorAll<HTMLElement>('.tl-row')) {
        if (row.dataset.id === plan.lit || row.dataset.groupOf === plan.lit)
          row.dataset.lit = String(plan.onto ? 'onto' : 'true');
      }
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
      unlight();
      if (!moved || edit === null) return false;
      state.edit(edit as TimelineEdit);
      return true;
    },
    cancel: () => {
      unlight();
      state.say('Drag cancelled');
    },
  };
}
