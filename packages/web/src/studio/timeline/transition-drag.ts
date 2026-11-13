/**
 * Changing a transition's length by dragging the edge of its block that lies away from the cut
 * (a transition on a clip's start has its right edge, on a clip's end its left edge; on a cut
 * the end-aligned one the left edge, the start-aligned one the right edge, and a centered one
 * either, the two mirroring each other). The edge snaps like a clip's, lies on the frame grid and
 * stops where the transition can get no longer (the limit of a length, or the most its clips can
 * hold); the drag is one step of the history, and Esc takes it back.
 */

import { applyEdit, TRANSITION_LIMITS } from '@ord/core/edit';
import { onFrame } from './axis.ts';
import { SNAP_PX, nearestTarget } from './snap.ts';
import type { SnapTarget } from './snap.ts';
import { targetsFor } from './pointer.ts';
import type { Drag, PointerHost } from './pointer.ts';
import { findWindow, seconds } from './transition-view.ts';

/**
 * The longest the transition `id` can be on the committed timeline: the length it would play if
 * it asked for the most (shorter when the clips it is on have no more to give).
 */
function longestOf(host: PointerHost, id: string): number {
  const { state } = host;
  const result = applyEdit(
    state.committed.timeline,
    state.layout,
    {
      op: 'setTransition',
      transition: id,
      patch: { durationMs: TRANSITION_LIMITS.max },
    },
    state.editContext(),
  );
  const found = result.ok ? findWindow(result.timeline, id, host.frameMs()) : null;
  const played = found === null ? 0 : found.window.end - found.window.start;
  return Math.max(TRANSITION_LIMITS.min, Math.min(TRANSITION_LIMITS.max, played));
}

/** Drags the `side` edge of the block of transition `id`. */
export function transitionDrag(host: PointerHost, id: string, side: 'left' | 'right'): Drag {
  const { state } = host;
  const found = findWindow(state.committed.timeline, id, host.frameMs());
  if (found === null) return { move() {}, finish: () => false, cancel() {} };
  const { transition, cut } = found.window;
  const mirrored = transition.at.edge === 'join' && transition.at.align === 'center';
  const original = transition.durationMs;
  const longest = longestOf(host, id);
  const exclude = new Set([id]);
  let targets: SnapTarget[] | null = null;
  let moved = false;
  const stopMessage =
    longest < TRANSITION_LIMITS.max
      ? 'The transition cannot be longer: the clips on it have no more to give'
      : `The transition cannot be longer than ${seconds(TRANSITION_LIMITS.max)}`;
  return {
    move(event) {
      let to = host.timeAt(event.clientX);
      host.guide(null);
      if (host.snapping() && !event.shiftKey) {
        targets ??= targetsFor(host, exclude);
        const target = nearestTarget(to, targets, SNAP_PX / host.pxPerMs());
        if (target !== null) {
          to = target.at;
          host.guide(target.at);
        }
      }
      to = onFrame(to, host.frameMs());
      const away = side === 'right' ? to - cut : cut - to;
      const asked = Math.round(mirrored ? 2 * away : away);
      const length = Math.min(longest, Math.max(TRANSITION_LIMITS.min, asked));
      if (length === original) {
        // Back where it began: the project as it was (the edit would be refused as no change).
        state.cancel();
      } else {
        moved = true;
        state.previewEdit({ op: 'setTransition', transition: id, patch: { durationMs: length } });
      }
      // After the step, which says its own name: the status line tells why the edge stops.
      if (asked > longest) state.say(stopMessage);
    },
    finish() {
      host.guide(null);
      state.say(null);
      const changed = moved && state.dragging;
      state.finish('Change transition length');
      return changed;
    },
    cancel() {
      host.guide(null);
      state.say(null);
      state.cancel();
    },
  };
}
