/**
 * The offer to make a card join's transition the default of new projects (the "Make default"
 * button beside the chip), which follows a drag of the transition's length.
 */

import type { StudioState } from '../../project/studio-state.ts';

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
export class CardDefaultOffer {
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
