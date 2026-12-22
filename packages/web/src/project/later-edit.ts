/**
 * An edit by work that takes a while: by the time it is done another version may be open, or the
 * user may be in the middle of a drag. Read the project only after `ready`.
 */

import { isTextEntry } from '../keys/control-keys.ts';
import type { StudioState, TimelineSelection } from './studio-state.ts';

const IDLE_POLL_MS = 100;

/** `here`: also when the playback was loaded again; `closed`: the screen was left. */
export type LaterStatus = 'here' | 'other' | 'closed';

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

  /** A step of the history ends an edit in progress: change the project in the turn this resolves in. */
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

  own(edit: () => void): void {
    const undisturbed = this.undisturbed;
    edit();
    if (undisturbed) this.step = this.state.step;
  }
}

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
