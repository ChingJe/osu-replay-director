/** What the system shows of the export queue outside the application, decided in one place. */
import {
  DEFAULT_EXPORT_NOTICES,
  EMPTY_RUN,
  endedSince,
  followRun,
  runIsOver,
  runShare,
  withRunProgress,
} from '@ord/core';
import type { ExportNotices, ExportProgress, ExportQueueState, QueueRun } from '@ord/core';

export interface QueueSignals {
  /** The bar on the taskbar button (`share` 0–1); null for none. */
  readonly taskbar: {
    readonly share: number;
    readonly mode: 'normal' | 'paused' | 'error';
  } | null;
  /** How often the taskbar button was to flash since the application was last in front; 0 ends it. */
  readonly flashes: number;
  readonly keepAwake: boolean;
}

export class QueueAttention {
  #notices: ExportNotices = DEFAULT_EXPORT_NOTICES;
  #front: boolean;
  #run: QueueRun = EMPTY_RUN;
  #paused = false;
  /** An export failed since the application was last in front. */
  #failed = false;
  #flashes = 0;

  constructor(front: boolean) {
    this.#front = front;
  }

  setNotices(notices: ExportNotices): void {
    this.#notices = notices;
  }

  setFront(front: boolean): void {
    this.#front = front;
    if (!front) return;
    this.#failed = false;
    this.#flashes = 0;
  }

  queueChanged(state: ExportQueueState): void {
    const before = this.#run;
    this.#run = followRun(before, state.items);
    this.#paused = state.paused;
    if (this.#front) return;
    const ended = endedSince(before, this.#run);
    const failed = ended.some((item) => item.state === 'failed');
    if (failed) this.#failed = true;
    if (failed || (ended.length > 0 && runIsOver(this.#run))) this.#flashes++;
  }

  progressed(id: string, progress: ExportProgress): void {
    this.#run = withRunProgress(this.#run, id, progress);
  }

  signals(): QueueSignals {
    const { taskbarProgress, flashWhenFinished, keepAwake } = this.#notices;
    const shown = taskbarProgress && (this.#failed || !runIsOver(this.#run));
    return {
      taskbar: shown
        ? {
            share: runShare(this.#run),
            mode: this.#failed ? 'error' : this.#paused ? 'paused' : 'normal',
          }
        : null,
      flashes: flashWhenFinished ? this.#flashes : 0,
      // A paused queue lets the export that is running go on, so the pause says nothing here.
      keepAwake: keepAwake && this.#run.some((item) => item.state === 'running'),
    };
  }
}
