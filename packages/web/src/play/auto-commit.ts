/**
 * Auto's cursor options changed, in the player or the studio: they are the project's, so each change is a step
 * of its history. A slider sends a change for every move; moves that follow each other are one
 * step, so that one undo takes the whole gesture back.
 */

import type { AppliedMod } from '@ord/core';
import type { AutoSettings } from '../prefs/prefs.ts';
import type { StudioState } from '../project/studio-state.ts';

/** Changes this close to the last one, in ms, go into the step it made. */
const MERGE_MS = 1000;

/** The name of the step in the history. */
export const AUTO_STEP_LABEL = 'Auto cursor';

/** The name of the step a change of the mods is: it loads the play again, and fits the time line to it. */
export const AUTO_MODS_STEP_LABEL = 'Auto mods';

export class AutoCommit {
  /** The step the last change made and when, while it is the last step of the history. */
  private last: { readonly step: object | null; readonly at: number } | null = null;

  /** The step the last change of the mods made, until a load of those mods has succeeded. */
  private modsStep: object | null = null;

  private readonly state: () => StudioState | null;
  private readonly now: () => number;

  /** `state` is the studio's state (null before the playback has loaded); `now` the clock, ms. */
  constructor(state: () => StudioState | null, now: () => number = () => performance.now()) {
    this.state = state;
    this.now = now;
  }

  /** Makes `auto` the project's Auto play, as a step of its history or as part of the last one. */
  set(auto: AutoSettings): void {
    const state = this.state();
    if (state === null) return;
    const at = this.now();
    const { last } = this;
    if (last !== null && state.undoStep === last.step && at - last.at < MERGE_MS) {
      state.refit({ ...state.committed, auto });
      this.last = { step: last.step, at };
      return;
    }
    state.commit({ auto }, AUTO_STEP_LABEL);
    this.last = { step: state.undoStep, at };
  }

  /**
   * Makes `auto`, whose mods are other than the project's, a step of its own: never part of the
   * cursor step before it, and the cursor changes after it do not join it.
   */
  setMods(auto: AutoSettings): void {
    const state = this.state();
    if (state === null) return;
    state.commit({ auto }, AUTO_MODS_STEP_LABEL);
    this.last = null;
    this.modsStep = state.undoStep;
  }

  /**
   * A playback loaded with `mods`: when they are the project's, the change of mods that asked for
   * them has worked, and a later failure is not its.
   */
  loaded(mods: readonly AppliedMod[]): void {
    const auto = this.state()?.committed.auto;
    if (auto !== undefined && auto !== null && JSON.stringify(auto.mods) === JSON.stringify(mods)) {
      this.modsStep = null;
    }
  }

  /**
   * Whether a load that has failed now is the load of a change of the mods, which one undo takes
   * back: no load of those mods has succeeded since, and no other step came after it.
   */
  undoesFailedLoad(): boolean {
    const state = this.state();
    return state !== null && this.modsStep !== null && state.undoStep === this.modsStep;
  }
}
