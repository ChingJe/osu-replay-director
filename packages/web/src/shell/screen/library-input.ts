/**
 * The library screen's keyboard and file drops. The keys come from the library's shortcut
 * table (the same one the F1 list shows), plus Ctrl+F for the search; files dropped anywhere on
 * the window are imported.
 */

import { openShortcuts } from '../../help/manual.ts';
import { dropFiles, dropProjectFile } from '../../ipc.ts';
import { LIBRARY_SHORTCUTS, matchCommonShortcut, matchShortcut } from '../../keys/shortcuts.ts';
import type { LibraryAction } from '../../keys/shortcuts.ts';
import { listControlUsesKey } from '../../keys/control-keys.ts';
import { describeError, describeIpcError } from '../../messages.ts';
import { showToast } from '../../ui/toast.ts';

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
      if (dialogIsOpen()) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.menu, [data-manual="drawer"]')) return;
      if (event.ctrlKey && !event.altKey && event.code === 'KeyF') {
        event.preventDefault();
        run('search');
        return;
      }
      if (!event.repeat && matchCommonShortcut(event, target) === 'shortcuts') {
        event.preventDefault();
        openShortcuts('library');
        return;
      }
      const action = matchShortcut(LIBRARY_SHORTCUTS, event)?.action;
      if (action === undefined) return;
      if (target === search) {
        // The search box keeps its own keys, except moving through the list, playing and the
        // preview's switch.
        if (!['next', 'previous', 'play', 'musicPreview'].includes(action)) return;
      } else {
        if (listControlUsesKey(target, event.key)) return;
        if (action === 'play' && target?.closest(ENTER_HANDLED_BY)) return;
        // The filter panel and the condition chips keep their keys.
        if (target?.closest('#filter-panel, [data-chip]')) return;
      }
      // Held down, a key that plays or switches must not do it over and over.
      if ((action === 'play' || action === 'musicPreview') && event.repeat) return;
      event.preventDefault();
      run(action);
    },
    { signal },
  );
}

function dialogIsOpen(): boolean {
  return document.querySelector('dialog[open]') !== null;
}

/**
 * Imports dropped files: the main process checks their paths and names them by tokens. Those
 * it refuses are told; the others are imported.
 */
export async function importDroppedFiles(
  files: readonly File[],
  to: {
    project(token: string): void;
    files(tokens: string[]): Promise<void>;
  },
): Promise<void> {
  // A project file goes to the projects (and the tab that lists them); the rest is imported.
  const isProject = (file: File): boolean => file.name.toLowerCase().endsWith('.ordproject');
  for (const file of files.filter(isProject)) {
    try {
      to.project(await dropProjectFile(file));
    } catch (error) {
      showToast(`${file.name}: ${describeError(error)}`, 'error');
    }
  }
  const others = files.filter((file) => !isProject(file));
  if (others.length === 0) return;
  const dropped = await dropFiles(others);
  for (const entry of dropped) {
    if (!entry.ok) showToast(`${entry.name}: ${describeIpcError(entry.error)}`, 'error');
  }
  await to.files(dropped.flatMap((entry) => (entry.ok ? [entry.token] : [])));
}

/**
 * Marks `screen` with `is-over` while files are dragged over the window, and calls `onFiles`
 * with the files dropped. None are taken while a dialog is open.
 */
export function listenFileDrops(
  screen: HTMLElement,
  onFiles: (files: File[]) => void,
  signal: AbortSignal,
): void {
  let depth = 0;
  window.addEventListener(
    'dragenter',
    (event) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      depth++;
      if (!dialogIsOpen()) screen.classList.add('is-over');
    },
    { signal },
  );
  window.addEventListener(
    'dragover',
    (event) => {
      event.preventDefault();
      if (dialogIsOpen() && event.dataTransfer) event.dataTransfer.dropEffect = 'none';
    },
    { signal },
  );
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
      if (dialogIsOpen()) return;
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length > 0) onFiles(files);
    },
    { signal },
  );
}
