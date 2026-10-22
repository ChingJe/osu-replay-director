/**
 * The export queue panel: a toolbar button with the running job's progress ring opens a panel
 * listing the jobs (title, file name, state, progress with frames, render speed and time left),
 * with cancel, remove, move up and down, pause and resume, and "Show in folder" for finished
 * ones. It follows `export.changed` and `export.progress`.
 */

export interface QueuePanel {
  /** The toolbar button (to place in the top bar). */
  readonly button: HTMLElement;
  dispose(): void;
}

export function createQueuePanel(): QueuePanel {
  throw new Error('not implemented');
}
