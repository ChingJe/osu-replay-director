/**
 * A plain confirmation: a dialog with some text, a Cancel button and a button that confirms. It
 * resolves to whether the user confirmed; Esc, the close button, a click outside and Cancel all
 * answer no. The focus starts on Cancel, so that a stray Enter never confirms. A dialog with a
 * body of its own to fill in (a field, a choice, a progress) builds with `openDialog` instead.
 */

import { el } from '../dom.ts';
import { openDialog } from './dialog.ts';

export interface ConfirmDialogOptions {
  title: string;
  /** For tests (`data-dialog`). */
  name: string;
  size?: 'sm' | 'md' | 'lg';
  /** What the dialog says. */
  body: readonly (Node | string)[];
  /** The confirming button's content: its label, or an icon and a label. */
  confirmLabel: string | readonly (Node | string)[];
  /** The confirming button is red: what it does cannot be undone, or removes something. */
  danger?: boolean;
  /** The buttons are the small size (`btn--sm`), as in the settings. */
  compact?: boolean;
}

/** Asks `options.title`; resolves to whether the user confirmed. */
export function confirmDialog(options: ConfirmDialogOptions): Promise<boolean> {
  return new Promise((resolve) => {
    let confirmed = false;
    const dialog = openDialog({
      title: options.title,
      name: options.name,
      size: options.size ?? 'sm',
      onClose: () => resolve(confirmed),
    });
    dialog.body.append(...options.body);
    const size = options.compact === true ? ' btn--sm' : '';
    const cancel = el('button', {
      class: `btn${size}`,
      text: 'Cancel',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    const confirm = el(
      'button',
      {
        class: `btn${size}${options.danger === true ? ' btn--danger' : ' btn--primary'}`,
        attrs: { type: 'button', 'data-action': 'confirm' },
      },
      typeof options.confirmLabel === 'string' ? [options.confirmLabel] : [...options.confirmLabel],
    );
    cancel.addEventListener('click', () => dialog.close());
    confirm.addEventListener('click', () => {
      confirmed = true;
      dialog.close();
    });
    dialog.footer.append(cancel, confirm);
    cancel.focus();
  });
}
