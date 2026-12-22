/**
 * An edit of the project by work that takes a while (a file being imported, read or chosen). By
 * the time it is done another version may be open, the screen may have been left, or the user may
 * be in the middle of something. Such work is given a `LaterEdit` when it starts, waits for
 * `ready` before it changes the project, and reads the project only after that.
 */

import { isTextEntry } from '../keys/control-keys.ts';
import type { StudioState, TimelineSelection } from './studio-state.ts';

/** How often a wait for the user's edit to end looks again, ms. */
const IDLE_POLL_MS = 100;

/**
 * Where the project the work began for is: `here` (the one open; the playback may have been loaded
 * again meanwhile), `other` (another version was opened in its place) or `closed` (the screen was
 * left).
 */
export type LaterStatus = 'here' | 'other' | 'closed';

/** Whether the user is in a field text or a number is typed in. */
function typing(): boolean {
  return typeof document !== 'undefined' && isTextEntry(document.activeElement);
}

export class LaterEdit {
  readonly state: StudioState;
  private readonly whose: object;
  private step: object;
  private readonly selection: TimelineSelection;
  private waited = false;

  constructor(state: StudioState) {
    this.state = state;
    this.whose = state.lineage;
    this.step = state.step;
    this.selection = state.selected;
  }

  get status(): LaterStatus {
    if (this.state.closed) return 'closed';
    return this.state.lineage === this.whose ? 'here' : 'other';
  }

  /**
   * Waits until no edit is in progress (`StudioState.dragging`: a drag, or a field whose value the
   * monitor shows while it is typed): making a step of the history ends it and would lose what was
   * being done. `here`: the project may be changed, in the same turn; `busy`: the edit did not end
   * within `maxWaitMs`.
   */
  ready(): Promise<LaterStatus>;
  ready(maxWaitMs: number): Promise<LaterStatus | 'busy'>;
  async ready(maxWaitMs = Number.POSITIVE_INFINITY): Promise<LaterStatus | 'busy'> {
    for (let waited = 0; this.status === 'here' && this.state.dragging; waited += IDLE_POLL_MS) {
      if (waited >= maxWaitMs) return 'busy';
      this.waited = true;
      await new Promise((resolve) => setTimeout(resolve, IDLE_POLL_MS));
    }
    return this.status;
  }

  /**
   * Whether the user has done nothing since the work began: only then may it move the selection to
   * what it made.
   */
  get undisturbed(): boolean {
    const { state } = this;
    return (
      !this.waited &&
      state.step === this.step &&
      state.selected === this.selection &&
      !state.dragging &&
      !typing()
    );
  }

  /** Runs `edit`, an edit of the project that is part of the work and nothing the user did. */
  own(edit: () => void): void {
    const undisturbed = this.undisturbed;
    edit();
    if (undisturbed) this.step = this.state.step;
  }
}

/**
 * Waits until the project `work` began for may be changed; false when it is not open any more, and
 * the user is told that `name` was not applied when another version is. `done` is what was done
 * with it all the same.
 */
export async function mayApply(
  work: LaterEdit,
  name: string,
  toast: (message: string, kind: 'warning') => void,
  done?: 'imported' | 'installed',
): Promise<boolean> {
  const ready = await work.ready();
  if (ready === 'other') {
    const what = done === undefined ? 'not applied' : `${done} but not applied`;
    toast(`${name} was ${what}: another version was opened.`, 'warning');
  }
  return ready === 'here';
}
