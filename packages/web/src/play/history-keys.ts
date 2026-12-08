/**
 * Undo and redo while the studio's playback loads again. The studio is part of the mounted
 * playback, so its keys are gone from the moment the playback is mounted again (a skin chosen, an
 * undo that changes the look) until the new one has loaded; the project and its history stay. A
 * Ctrl+Z pressed then (or after a load that failed, which has no studio either) is not lost: it
 * takes the project's last step as it does in the studio, and the playback loaded for the step
 * before is loaded again for the one the project is at.
 */

import { dialogHasKeys, popupOrControlUsesKey } from '../keys/control-keys.ts';
import { historyMessage, studioKey } from '../studio/control/actions.ts';
import type { StudioState } from '../project/studio-state.ts';

/** What the keys act on. */
export interface HistoryKeysHost {
  /** Stops them, when the playback is taken down. */
  readonly signal: AbortSignal;
  /** The project's state (null before the playback has loaded for the first time). */
  state(): StudioState | null;
  /** Whether there is no studio to take the keys: the playback is loading, or its load failed. */
  withoutStudio(): boolean;
  toast(message: string): void;
}

/** Takes Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y for the project's history while `host` is loading. */
export function followHistoryKeys(host: HistoryKeysHost): void {
  document.addEventListener(
    'keydown',
    (event) => {
      const action = studioKey(event);
      if (action?.type !== 'undo' && action?.type !== 'redo') return;
      const state = host.state();
      if (state === null || !host.withoutStudio()) return;
      // A dialog, an open menu or a field typed into has the key, as it has it in the studio.
      const target = event.target as Element | null;
      if (dialogHasKeys(target) || popupOrControlUsesKey(target, event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      host.toast(historyMessage(action.type, action.type === 'undo' ? state.undo() : state.redo()));
    },
    { signal: host.signal },
  );
}
