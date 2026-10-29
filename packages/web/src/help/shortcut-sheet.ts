/**
 * The shortcut list (F1): a dialog listing the keys of the current screen and
 * the ones that work everywhere, drawn from the same tables the key handling
 * uses. F1 again or Esc closes it; while it is open no key reaches the screen
 * behind it.
 */

import { el } from '../dom.ts';
import { openDialog } from '../ui/dialog.ts';
import { COMMON_SHORTCUTS, matchShortcut, rowLabels, shortcutGroups } from '../keys/shortcuts.ts';
import type { HelpScreen, ShortcutTable } from '../keys/shortcuts.ts';

/** Closes the list while it is open. */
let closeOpenSheet: (() => void) | null = null;

/**
 * Shows the shortcut list for `screen` (every screen's for null), or closes it
 * when it is already open. `onManual` opens the manual, for the link at the
 * bottom.
 */
export function toggleShortcutSheet(screen: HelpScreen | null, onManual: () => void): void {
  if (closeOpenSheet) {
    closeOpenSheet();
    return;
  }
  const { dialog, body, footer, close } = openDialog({
    title: 'Keyboard shortcuts',
    name: 'shortcuts',
    onClose: () => {
      closeOpenSheet = null;
    },
  });
  closeOpenSheet = close;
  dialog.classList.add('shortcut-sheet');
  body.append(...shortcutGroups(screen).map(groupElement));
  const manual = el('button', {
    class: 'btn btn--ghost btn--sm',
    text: 'See the full manual →',
    attrs: { type: 'button', 'data-shortcuts': 'manual' },
  });
  manual.addEventListener('click', () => {
    close();
    onManual();
  });
  footer.append(
    el('span', { class: 'shortcut-sheet__hint faint' }, ['Press ', key('Esc'), ' to close']),
    manual,
  );
  dialog.addEventListener('keydown', (event) => {
    // The screen behind must not act on keys pressed here (Esc would also leave the player).
    event.stopPropagation();
    if (event.repeat) return;
    if (matchShortcut(COMMON_SHORTCUTS, event)?.action === 'shortcuts') {
      event.preventDefault();
      close();
    }
  });
}

function groupElement(table: ShortcutTable<unknown>): HTMLElement {
  return el('section', { class: 'shortcut-group', attrs: { 'data-shortcuts': table.screen } }, [
    el('h4', { class: 'section-label', text: table.title }),
    el(
      'dl',
      { class: 'shortcut-list' },
      table.rows.flatMap((row) => [
        el('dt', {}, joinKeys(rowLabels(row))),
        el('dd', { text: row.text }),
      ]),
    ),
  ]);
}

/** Key caps separated by " / ". */
export function joinKeys(labels: readonly string[]): (HTMLElement | string)[] {
  return labels.flatMap((label, i) => (i === 0 ? [key(label)] : [' / ', key(label)]));
}

function key(label: string): HTMLElement {
  return el('kbd', { class: 'kbd', text: label });
}
