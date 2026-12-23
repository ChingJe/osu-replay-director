import type { OfferedLeftBehind } from '@ord/core';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import { showToast } from '../../ui/toast.ts';

const SHOWN_MS = 20_000;

export function leftBehindText({ what, folder, names, count }: OfferedLeftBehind): string {
  if (what === 'library') {
    return `Your earlier library is still in ${folder}. To open it, choose “Use an existing folder…” in Settings → Library.`;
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
