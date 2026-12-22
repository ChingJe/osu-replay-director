/**
 * Auto's cursor options changed, in the player or the studio: they are the project's, so each change is a step
 * of its history. Changes that follow each other, as a held arrow key on a slider sends them, are
 * one step, so that one undo takes them all back; the drag of a slider is always a step of its own.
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

  /** The steps that changed the mods. */
  private readonly modsSteps = new WeakSet<object>();
  /** The mods (as JSON) a playback has loaded with since the project was opened. */
  private readonly loadedMods = new Set<string>();

  private readonly state: () => StudioState | null;
  private readonly now: () => number;

  /** `state` is the studio's state (null before the playback has loaded); `now` the clock, ms. */
  constructor(state: () => StudioState | null, now: () => number = () => performance.now()) {
    this.state = state;
    this.now = now;
  }

  /** Shows `auto` as an edit in progress, which `set` makes a step; null takes it back. */
  drag(auto: AutoSettings | null): void {
    const state = this.state();
    if (auto === null) state?.cancel();
    else state?.preview({ auto });
  }

  /** Makes `auto` the project's Auto play, as a step of its history, or as part of the last one when no drag ends with it. */
  set(auto: AutoSettings): void {
    const state = this.state();
    if (state === null) return;
    if (state.dragging) {
      state.commit({ auto }, AUTO_STEP_LABEL);
      this.last = null;
      return;
    }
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
    if (state.undoStep !== null) this.modsSteps.add(state.undoStep);
  }

  /**
   * A playback loaded with `mods`: they have worked, so a failure that comes later is not a fault
   * of theirs.
   */
  loaded(mods: readonly AppliedMod[]): void {
    this.loadedMods.add(JSON.stringify(mods));
  }

  /**
   * The step a failed load can offer to take back: the last step an undo would take is a change of
   * the mods, and the mods the project has now have not loaded since it was opened. Null: none.
   */
  failedLoadStep(): object | null {
    const state = this.state();
    const step = state?.undoStep ?? null;
    if (state === null || step === null || !this.modsSteps.has(step)) return null;
    const mods = state.committed.auto?.mods ?? [];
    return this.loadedMods.has(JSON.stringify(mods)) ? null : step;
  }

  /**
   * Takes back `step` (what `failedLoadStep` gave) as Ctrl+Z does; nothing when it is not the last
   * step any more. Gives the step's name, or null.
   */
  undoStep(step: object): string | null {
    const state = this.state();
    return state !== null && state.undoStep === step ? state.undo() : null;
  }
}
