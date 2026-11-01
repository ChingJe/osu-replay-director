/**
 * The drag of a keyframe's diamond along its row: it follows the pointer, snapped to the frame
 * grid and to the targets of the timeline (the other keyframes among them), kept within its clip
 * (a group's within the video). A move onto another keyframe of the same property is refused by
 * the edit and the last accepted place stays. The whole drag is one step of the history; a
 * group's thin row moves every key at that instant together.
 */

import { keyTimeFor, keyEdit, keyOf } from './key-model.ts';
import type { KeySelection } from './key-model.ts';
import { keyId } from './snap.ts';
import { afterThreshold, snapAt } from './pointer.ts';
import type { Drag, PointerHost } from './pointer.ts';
import type { TimelineEdit } from '@ord/core/edit';

/** The edits that put every key of `selection` at the keys' time `at` (counted from each one's base). */
function moveEdits(host: PointerHost, selection: KeySelection, videoTime: number): TimelineEdit[] {
  const { timeline } = host.state.committed;
  return selection.refs.map((ref) =>
    keyEdit(ref.owner, ref.property, {
      kind: 'move',
      key: ref.key,
      at: keyTimeFor(timeline, ref.owner, videoTime),
    }),
  );
}

/** Drags the keyframes of `selection`. */
export function keyDrag(host: PointerHost, event: PointerEvent, selection: KeySelection): Drag {
  const { state } = host;
  const skip = new Set(selection.refs.map((ref) => keyId(ref.owner.id, ref.property, ref.key)));
  const first = selection.refs[0]!;
  const start = keyOf(state.committed.timeline, first);
  return afterThreshold(
    event,
    () => (ev) => {
      const time = snapAt(host, ev.clientX, ev.shiftKey, new Set(), undefined, skip);
      const edits = moveEdits(host, selection, time);
      const target = keyTimeFor(state.committed.timeline, first.owner, time);
      if (start !== null && Math.abs(target - start.at) < 1e-6) {
        // Back where it began: the project as it was.
        state.cancel();
        state.say(null);
        return;
      }
      state.previewEdit(edits);
    },
    () => {
      host.guide(null);
      const moved = state.dragging;
      state.finish('Move keyframe');
      return moved;
    },
    () => {
      host.guide(null);
      state.cancel();
    },
  );
}
