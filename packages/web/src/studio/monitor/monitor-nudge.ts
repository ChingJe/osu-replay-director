/** The arrow keys on the monitor: the edit that moves the clips selected by a step, and the run of such moves. */

import type { TimelineEdit } from '@ord/core/edit';
import { clipsOnPicture } from './monitor-pick.ts';
import type { PickTarget } from './monitor-pick.ts';
import { Nudge } from '../../ui/nudge.ts';
import type { StudioState } from '../../project/studio-state.ts';

/** The edit that moves the clips `ids` by `dx`, `dy` reference pixels at video time `at`. */
export function nudgeClips(
  ids: readonly string[],
  at: number,
  dx: number,
  dy: number,
): TimelineEdit {
  return { op: 'monitorDrag', clips: [...ids], at, drag: { kind: 'move', delta: [dx, dy] } };
}

/** What the arrow keys on the monitor need of the studio. */
export interface MonitorNudgeHost {
  readonly state: StudioState;
  /** What the frame at video time `at` has on the picture. */
  targetsAt(at: number): readonly PickTarget[];
  /** The playhead, video ms. */
  time(): number;
}

/**
 * Moves the selected clips on the picture by the arrow keys: the moves of keys held down (or
 * pressed in quick succession) show live and become one step of the history once they stop.
 */
export class MonitorNudge {
  private readonly host: MonitorNudgeHost;
  private readonly run: Nudge<{ at: number; clips: readonly string[] }>;

  constructor(host: MonitorNudgeHost) {
    this.host = host;
    const { state } = host;
    this.run = new Nudge({
      show: (_run, start, dx, dy) => state.previewEdit(nudgeClips(start.clips, start.at, dx, dy)),
      finish: () => state.finish('Nudge on the picture'),
      cancel: () => state.cancel(),
    });
  }

  /** Whether moves are being shown that are not kept yet. */
  get active(): boolean {
    return this.run.active;
  }

  /** Moves the selected clips by `dx`, `dy` reference pixels more. */
  move(dx: number, dy: number): void {
    // Only the clips on the picture: the edit refuses the whole move for one that is not.
    const at = this.host.time();
    const clips = clipsOnPicture(this.host.targetsAt(at), this.host.state.selected.clips);
    if (clips.length === 0) return;
    // The frame the moves start from: the playhead's, when the run began.
    this.run.move(clips.join(','), dx, dy, () => ({ at, clips }));
  }

  /** Keeps the moves shown as one step. */
  end(): void {
    this.run.end();
  }

  /** Takes the moves shown back (Esc); returns whether there were any. */
  cancel(): boolean {
    return this.run.cancel();
  }

  dispose(): void {
    this.run.dispose();
  }
}
