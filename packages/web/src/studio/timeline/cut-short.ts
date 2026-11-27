/** What the user is told when a speed change left a clip shorter than asked. */

import type { EditOutcome } from '../../project/studio-state.ts';
import { showToast } from '../../ui/toast.ts';

/** The toast's words. */
export const CUT_SHORT_TOAST = 'The clip ends where the next clip or its file ends';

/** Tells the user a speed change was cut short. */
export function toastCutShort(): void {
  showToast(CUT_SHORT_TOAST, 'warning');
}

/** Tells the user when `outcome` is an edit that was cut short. */
export function toastIfCutShort(outcome: EditOutcome): void {
  if (outcome.ok && outcome.cutShort === true) toastCutShort();
}
