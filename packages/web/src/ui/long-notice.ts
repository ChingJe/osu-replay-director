import { showToast } from './toast.ts';

export const LONG_NOTICE_MS = 8000;

/** A warning too long for the top bar's slot, and worth being read to the end. */
export function showLongNotice(text: string): void {
  showToast(text, 'warning', { inPage: true, durationMs: LONG_NOTICE_MS });
}
