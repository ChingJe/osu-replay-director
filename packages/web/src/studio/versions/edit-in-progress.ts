/**
 * Whether a change of the studio's project left it as it was written, because it only took back
 * an edit in progress (Esc, a dialog's Cancel): such a change makes no new version of the project,
 * so nothing is written for it.
 */

import type { StudioProject } from '../../project/project.ts';

/** Whether two projects hold the very same parts (a project made again from the same parts is not another). */
function sameFields(a: StudioProject, b: StudioProject): boolean {
  const keys = Object.keys(a) as (keyof StudioProject)[];
  return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key], b[key]));
}

/** What a change of the project is, as far as writing it goes. */
export type Settled =
  /** A drag or a fit is going on: nothing is decided yet. */
  | 'busy'
  /** It put back the project that was written: nothing is to be written. */
  | 'taken back'
  /** The project is another from what was written. */
  | 'changed';

export class EditInProgress {
  private written: StudioProject;
  private drafted = false;

  /** `written` is the project as it is when the watching begins. */
  constructor(written: StudioProject) {
    this.written = written;
  }

  /** Called for each change of the project: `busy` while a drag or a fit goes on (`dragging`: it is a drag). */
  settle(committed: StudioProject, busy: boolean, dragging: boolean): Settled {
    if (busy) {
      // A project put in (another version opened) is the one a later drag may be taken back to.
      if (!dragging) this.written = committed;
      this.drafted ||= dragging;
      return 'busy';
    }
    const taken = this.drafted && sameFields(committed, this.written);
    this.drafted = false;
    this.written = committed;
    return taken ? 'taken back' : 'changed';
  }
}
