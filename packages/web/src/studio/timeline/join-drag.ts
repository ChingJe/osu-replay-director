/**
 * The drag of an edge of a card join's chip: the transition's length follows the pointer, in whole
 * frames. With the window on the card's side the edge away from the cut moves the length itself;
 * with it centred on the cut either edge does, the window growing or shrinking evenly on both sides
 * of the cut, so the length is twice the edge's distance from the cut. The clips do not move: a
 * length longer than the clips around the cut leave room for plays shorter (the chip says so). It
 * is one step of the history when the pointer is released, and nothing when it ends where it began.
 */

import { TRANSITION_LIMITS, effectiveTransition } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { StudioState } from '../studio-state.ts';
import { onFrame } from './axis.ts';
import { afterThreshold } from './pointer.ts';
import type { Drag, PointerHost } from './pointer.ts';

/** The transition into the clip `id` in the project the state shows now; null for none. */
function transitionInto(state: StudioState, id: string): string | null {
  const clip = state.timeline.video
    .flatMap((track) => track.clips)
    .find((entry) => entry.id === id);
  return clip !== undefined && 'transitionIn' in clip ? JSON.stringify(clip.transitionIn) : null;
}

/**
 * Which card join's length was just dragged, as long as the selection stays as it was and the
 * join still has the transition the drag made (an undo takes the offer away, a redo brings it
 * back): the chip then offers to make that transition the default of new projects.
 */
export class JoinOffer {
  private offer: { clip: string; selection: string; transition: string | null } | null = null;

  /** Offers the join into `clip` as the state has it now (the selection and the transition are the ones now). */
  set(clip: string, state: StudioState): void {
    this.offer = {
      clip,
      selection: JSON.stringify(state.selected),
      transition: transitionInto(state, clip),
    };
  }

  /** The clip whose join is on offer; null when none is, the selection changed since, or the transition is not the dragged one. */
  current(state: StudioState): string | null {
    if (this.offer === null) return null;
    if (JSON.stringify(state.selected) !== this.offer.selection) this.offer = null;
    if (this.offer === null) return null;
    return transitionInto(state, this.offer.clip) === this.offer.transition
      ? this.offer.clip
      : null;
  }
}

/** Drags the `edge` of the chip of the card join into the clip `id`. */
export function joinEdgeDrag(
  host: PointerHost,
  event: PointerEvent,
  id: string,
  edge: 'start' | 'end',
  offer: JoinOffer,
): Drag {
  const { state } = host;
  const frameMs = host.frameMs();
  const timeline = state.committed.timeline as EditTimeline;
  const join = effectiveTransition(timeline, id, { facts: host.facts(), frameMs });
  const clip = timeline.video.flatMap((track) => track.clips).find((entry) => entry.id === id);
  const transition = clip !== undefined && 'transitionIn' in clip ? clip.transitionIn : null;
  if (
    join === null ||
    join.join.kind !== 'card' ||
    transition === null ||
    (transition.kind !== 'fade' && transition.kind !== 'crossfade')
  ) {
    return { move() {}, finish: () => false, cancel() {} };
  }
  const limits = TRANSITION_LIMITS[transition.kind];
  const grabbed = host.timeAt(event.clientX);
  const share = join.align === 'center' ? 2 : 1;
  // The edge is dragged from where the length that was set puts it, which is not where it is drawn
  // when the clips around the cut shorten the window: a small drag then changes the length a little.
  const start = transition.durationMs;
  const unchanged = share * onFrame(start / share, frameMs);
  return afterThreshold(
    event,
    () => (ev) => {
      // How far the edge went from the cut: away from it for the end edge, towards it for the start.
      const moved = host.timeAt(ev.clientX) - grabbed;
      const away = start / share + (edge === 'start' ? -moved : moved);
      const length = Math.min(limits.max, Math.max(limits.min, share * onFrame(away, frameMs)));
      if (Math.abs(length - unchanged) < 1e-6) {
        state.cancel();
        state.say(null);
        return;
      }
      state.previewEdit({
        op: 'setTransition',
        clip: id,
        transition: { ...transition, durationMs: length },
      });
    },
    () => {
      const changed = state.dragging;
      if (changed) offer.set(id, state);
      state.finish('Transition length');
      return changed;
    },
    () => state.cancel(),
  );
}
