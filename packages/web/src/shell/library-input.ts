/**
 * The library screen's keyboard and file drops. The keys come from the library's shortcut
 * table (the same one the F1 list shows), plus Ctrl+F for the search; files dropped anywhere on
 * the window are imported.
 */

import { openShortcuts } from '../help/manual.ts';
import { COMMON_SHORTCUTS, LIBRARY_SHORTCUTS, matchShortcut } from '../help/shortcuts.ts';
import type { LibraryAction } from '../help/shortcuts.ts';
import { bridge } from '../library/ipc.ts';
import { controlUsesKey } from '../ui/control-keys.ts';

/** Elements that handle Enter themselves; elsewhere Enter plays. */
const ENTER_HANDLED_BY =
  'button, a, textarea, select, [contenteditable], [role="option"]:not(.difficulty-row), [role="switch"], .menu';

/** Calls `run` with the action of each library key pressed, until `signal` aborts. */
export function listenLibraryKeys(
  search: HTMLInputElement,
  run: (action: LibraryAction) => void,
  signal: AbortSignal,
): void {
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.defaultPrevented || event.isComposing) return;
      // Dialogs, menus and the manual keep their keys.
      if (document.querySelector('dialog[open]') !== null) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.menu, [data-manual="drawer"]')) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyF') {
        event.preventDefault();
        run('search');
        return;
      }
      if (!event.repeat && matchShortcut(COMMON_SHORTCUTS, event)?.action === 'shortcuts') {
        event.preventDefault();
        openShortcuts('library');
        return;
      }
      const action = matchShortcut(LIBRARY_SHORTCUTS, event)?.action;
      if (action === undefined) return;
      if (target === search) {
        // The search box keeps its own keys, except moving through the list and playing.
        if (action !== 'next' && action !== 'previous' && action !== 'play') return;
      } else {
        if (controlUsesKey(target, event.key)) return;
        if (action === 'play' && target?.closest(ENTER_HANDLED_BY)) return;
        // The filter panel and the condition chips keep their keys.
        if (target?.closest('#filter-panel, [data-chip]')) return;
      }
      if (action === 'play' && event.repeat) return;
      event.preventDefault();
      run(action);
    },
    { signal },
  );
}

/**
 * Marks `screen` with `is-over` while files are dragged over the window, and calls `onPaths`
 * with the paths of the files dropped.
 */
export function listenFileDrops(
  screen: HTMLElement,
  onPaths: (paths: string[]) => void,
  signal: AbortSignal,
): void {
  let depth = 0;
  window.addEventListener(
    'dragenter',
    (event) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      depth++;
      screen.classList.add('is-over');
    },
    { signal },
  );
  window.addEventListener('dragover', (event) => event.preventDefault(), { signal });
  window.addEventListener(
    'dragleave',
    () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) screen.classList.remove('is-over');
    },
    { signal },
  );
  window.addEventListener(
    'drop',
    (event) => {
      event.preventDefault();
      depth = 0;
      screen.classList.remove('is-over');
      const files = [...(event.dataTransfer?.files ?? [])];
      onPaths(files.map((file) => bridge().pathForFile(file)).filter((path) => path !== ''));
    },
    { signal },
  );
}
