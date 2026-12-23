import type { OfferedLeftBehind } from '@ord/core';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import { showToast } from '../../ui/toast.ts';

const SHOWN_MS = 20_000;

export function leftBehindText(left: OfferedLeftBehind): string {
  const { what, folder, names, count } = left;
  if (what === 'library') {
    return `Your library as it was before the move is in ${folder}. Anything added after the move is in ${left.complete}. Both open with “Use an existing folder…” in Settings → Library.`;
  }
  if (what === 'part') {
    const held = `${folder} holds only the old files that were not removed yet.`;
    return `Your library was moved to ${left.complete}. Connect its drive, then choose “Use an existing folder…” in Settings → Library to open it.${count > 0 ? ` ${held}` : ''}`;
  }
  const more = count > names.length ? ` and ${count - names.length} more` : '';
  if (what === 'copies') {
    return `Left in the new folder of the move that failed, ${folder}: ${names.join(', ')}${more}. The app removes only copies that are the same as the original.`;
  }
  return `Left in the old library folder, ${folder}: ${names.join(', ')}${more}. The app moves and removes only its own files, and none that changed during the move.`;
}

/** Says once what moves of the library left in the old folder. */
export async function tellLeftBehind(): Promise<void> {
  try {
    const found = await call('library.leftBehind', {});
    if (found.length === 0) return;
    for (const left of found) {
      const open = (): void => {
        call('library.openLeft', { token: left.token }).catch((error: unknown) =>
          showToast(describeError(error), 'error'),
        );
      };
      showToast(leftBehindText(left), 'info', {
        action: { label: 'Open folder', run: open },
        durationMs: SHOWN_MS,
        onlyInFront: true,
        inPage: true,
      });
    }
    await call('library.leftBehind', { told: true });
  } catch (error) {
    console.error(error);
  }
}
