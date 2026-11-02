/** The arrow keys on the monitor: the edit that moves the clips selected by a step. */

import type { TimelineEdit } from '@ord/core/edit';

/** The edit that moves the clips `ids` by `dx`, `dy` reference pixels at video time `at`. */
export function nudgeClips(
  ids: readonly string[],
  at: number,
  dx: number,
  dy: number,
): TimelineEdit {
  return { op: 'monitorDrag', clips: [...ids], at, drag: { kind: 'move', delta: [dx, dy] } };
}
