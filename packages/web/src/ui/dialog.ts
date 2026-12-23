/**
 * Dialogs: the native `<dialog>` shown modally (the browser keeps the focus
 * inside and closes it on Esc), with a title, a close button, a body and a
 * footer of buttons. A click on the backdrop closes it too.
 */

import { el } from '../dom.ts';
import { icon } from './icons.ts';
import { followDialogs } from './toast.ts';

export interface DialogParts {
  dialog: HTMLDialogElement;
  body: HTMLElement;
  footer: HTMLElement;
  close(): void;
}

/** The dialogs that are open, the one on top last. */
const opened: DialogParts[] = [];

/** Leaves every dialog as its own Cancel does, from the top; false when one has to stay just now. */
export function leaveDialogs(): boolean {
  for (const { dialog, close } of [...opened].reverse()) {
    close();
    if (dialog.open) return false;
  }
  return true;
}

/** Opens a dialog titled `title`; `onClose` runs once when it closes in any way. */
export function openDialog(options: {
  title: string;
  /** For tests (`data-dialog`). */
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Asked before the dialog is closed by its button, a click outside it or Esc; false keeps it open. */
  canClose?: () => boolean;
  onClose?: () => void;
}): DialogParts {
  const closeButton = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: { type: 'button', 'aria-label': 'Close' },
  });
  closeButton.append(icon('x'));
  const heading = el('h3', { text: options.title });
  const body = el('div', { class: 'dialog__body' });
  const footer = el('div', { class: 'dialog__foot' });
  const dialog = el('dialog', {
    class: `dialog dialog--${options.size ?? 'md'}`,
    attrs: { 'data-dialog': options.name },
  });
  dialog.append(el('div', { class: 'dialog__head' }, [heading, closeButton]), body, footer);
  const close = (): void => {
    if (options.canClose?.() === false) return;
    if (dialog.open) dialog.close();
  };
  dialog.addEventListener('cancel', (event) => {
    if (options.canClose?.() === false) event.preventDefault();
  });
  // Chromium closes a dialog at the second Esc whatever its `cancel` event says
  // (https://html.spec.whatwg.org/multipage/interaction.html#close-requests).
  const lifetime = new AbortController();
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || opened.at(-1) !== parts) return;
      if (options.canClose?.() === false) event.preventDefault();
    },
    { signal: lifetime.signal },
  );
  closeButton.addEventListener('click', close);
  // A click whose target is the dialog itself landed on the backdrop.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  const parts = { dialog, body, footer, close };
  dialog.addEventListener('close', () => {
    opened.splice(opened.indexOf(parts), 1);
    lifetime.abort();
    followDialogs();
    dialog.remove();
    options.onClose?.();
  });
  document.body.append(dialog);
  dialog.showModal();
  opened.push(parts);
  followDialogs();
  // An element that moves takes the toasts in it along.
  dialog.classList.toggle('dialog--still', dialog.querySelector('.toast') !== null);
  return parts;
}
