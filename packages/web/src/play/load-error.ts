/** What to tell the user about a playback that could not be loaded. */

import { IpcCallError } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { PlayLoadError } from '../playback/load.ts';

/**
 * The messages written for the user, and a generic one for anything unexpected (its details go
 * to the console).
 */
export function loadErrorMessage(error: unknown): string {
  if (error instanceof PlayLoadError) return error.message;
  if (error instanceof IpcCallError) return describeError(error);
  return 'Something went wrong while opening this play. Try again. If it keeps happening, the logs folder (Settings → General) says more.';
}
