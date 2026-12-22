import { showToast } from '../ui/toast.ts';

/** Says that the song takes much memory: at the bottom of the page, where a long text wraps. */
export function showSongNotice(message: string): void {
  showToast(message, 'warning', { inPage: true, durationMs: 8000 });
}
