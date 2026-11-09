/**
 * The settings' keys: Esc closes (or clears the search), `/` goes to the search box, and the
 * screen behind gets no key while the settings are open.
 */

import { openShortcuts } from '../help/manual.ts';
import { controlUsesKey } from '../keys/control-keys.ts';
import { matchCommonShortcut } from '../keys/shortcuts.ts';
import type { SettingsPage } from './settings-page.ts';

/** Listens until `signal` ends; `close` leaves the settings. */
export function listenToKeys(signal: AbortSignal, page: SettingsPage, close: () => void): void {
  const { search } = page;
  // The screen behind gets no key while the settings are open (its handlers listen on the
  // window, after this one on the document).
  document.addEventListener(
    'keydown',
    (event) => {
      event.stopPropagation();
      if (event.defaultPrevented || event.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      // A dialog over the settings (the move, a confirmation), a menu or a popover keeps its keys.
      // A dialog just closed may keep the focus until it is removed: its keys are the settings'.
      if (
        target?.closest('dialog[open], .menu') ||
        document.querySelector('dialog[open], .popover.is-open')
      )
        return;
      if (target?.closest('[data-manual="drawer"]')) return;
      if (!event.repeat && matchCommonShortcut(event, target) === 'shortcuts') {
        event.preventDefault();
        openShortcuts(null);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (target === search && search.value !== '') {
          page.clearSearch();
        } else {
          close();
        }
        return;
      }
      if (
        event.key === '/' &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !controlUsesKey(target, event.key)
      ) {
        event.preventDefault();
        search.focus();
        search.select();
      }
    },
    { signal },
  );
}
