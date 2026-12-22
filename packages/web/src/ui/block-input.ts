import { el } from '../dom.ts';
import { openDialog } from './dialog.ts';

export function blockInput(title: string): () => void {
  let done = false;
  const { dialog, body, close } = openDialog({
    title,
    name: 'busy',
    size: 'sm',
    canClose: () => done,
  });
  dialog.querySelector('[aria-label="Close"]')!.remove();
  // Chromium closes a dialog at the second Esc whatever its `cancel` event says
  // (https://html.spec.whatwg.org/multipage/interaction.html#close-requests).
  const keepOpen = (event: KeyboardEvent): void => {
    const onTop = [...document.querySelectorAll('dialog[open]')].at(-1) === dialog;
    if (event.key === 'Escape' && onTop) event.preventDefault();
  };
  window.addEventListener('keydown', keepOpen, true);
  body.append(el('span', { class: 'spinner' }));
  return () => {
    done = true;
    window.removeEventListener('keydown', keepOpen, true);
    close();
  };
}
