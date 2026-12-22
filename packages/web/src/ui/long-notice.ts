import { showToast } from './toast.ts';

/** A warning too long for the top bar's slot, and worth being read to the end. */
export function showLongNotice(text: string): void {
  showToast(text, 'warning', { inPage: true, durationMs: 8000 });
}
