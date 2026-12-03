/**
 * The lines the export page writes to the application's log about the job it runs
 * (`exportWorker.note`): one per step, never one per frame. They never fail the job: a line that
 * cannot be written is dropped.
 */

import { call } from '../ipc.ts';

/** Writes one line about a step of the job. */
export type JobNote = (message: string) => void;

/** The longest line the main process accepts (`exportWorker.note`). */
export const MAX_NOTE_CHARS = 500;

/** What a failure says, in a line: its name and message, without its stack. */
export function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

/** A {@link JobNote} for job `id`. */
export function jobNote(id: string): JobNote {
  return (message) => {
    call('exportWorker.note', { id, message: message.slice(0, MAX_NOTE_CHARS) }).catch(() => {});
  };
}
