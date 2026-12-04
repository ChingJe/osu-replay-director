/**
 * Auto's cursor options changed in the studio: they are the project's, so each change is a step
 * of its history. A slider sends a change for every move; moves that follow each other are one
 * step, so that one undo takes the whole gesture back.
 */

import type { AutoSettings } from '../prefs/prefs.ts';
import type { StudioState } from '../project/studio-state.ts';

/** Changes this close to the last one, in ms, go into the step it made. */
const MERGE_MS = 1000;

/** The name of the step in the history. */
export const AUTO_STEP_LABEL = 'Auto cursor';

export class AutoCommit {
  /** The step the last change made and when, while it is the last step of the history. */
  private last: { readonly step: object | null; readonly at: number } | null = null;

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
}

/** Where the player keeps the Auto settings it changed: read as they are, and written. */
export interface PlayerAuto {
  current(): AutoSettings;
  set(auto: AutoSettings): void;
}

/**
 * Sends a change of Auto's options where it belongs when it is made: to the project while the
 * studio is open, else to the player's settings (the mods stay what the settings have, since the
 * playback shows the project's). The answer is not fixed when the options panel is made: the
 * studio opens and closes on a playback that stays loaded.
 */
export class AutoChanges {
  private readonly project: AutoCommit;
  private readonly player: PlayerAuto;

  constructor(project: AutoCommit, player: PlayerAuto) {
    this.project = project;
    this.player = player;
  }

  /** `auto` was chosen in the options, `studio`: while the studio is open. */
  change(auto: AutoSettings, studio: boolean): void {
    if (studio) {
      this.project.set(auto);
      return;
    }
    const { cursor, naturalPreset } = auto;
    this.player.set({ ...this.player.current(), cursor, naturalPreset });
  }
}
