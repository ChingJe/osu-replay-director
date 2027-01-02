import { el } from '../dom.ts';
import { openDialog } from './dialog.ts';

const INPUT = [
  'keydown',
  'keyup',
  'beforeinput',
  'paste',
  'cut',
  'pointerdown',
  'click',
  'dblclick',
  'contextmenu',
  'wheel',
  'dragenter',
  'dragover',
  'drop',
] as const;

let blocking: HTMLDialogElement | null = null;

function stop(event: Event): void {
  if (blocking === null) return;
  // A question that opened over the block (closing the window) is still answered.
  const dialog = (event.target as Partial<Element> | null)?.closest?.('dialog') ?? null;
  if (dialog !== null && dialog !== blocking) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const { dataTransfer } = event as Partial<DragEvent>;
  if (dataTransfer) dataTransfer.dropEffect = 'none';
}

/** To be called before anything else listens: the window's listeners are called in their order. */
export function installInputBlock(target: Pick<Window, 'addEventListener'>): void {
  for (const type of INPUT) target.addEventListener(type, stop, { capture: true, passive: false });
}

/** Keeps every input from the page, under a dialog titled `title`, until the function returned is called. */
export function blockInput(title: string): () => void {
  let done = false;
  const { dialog, body, close } = openDialog({
    title,
    name: 'busy',
    size: 'sm',
    canClose: () => done,
  });
  blocking = dialog;
  dialog.querySelector('[aria-label="Close"]')!.remove();
  body.append(el('span', { class: 'spinner' }));
  return () => {
    done = true;
    if (blocking === dialog) blocking = null;
    close();
  };
}
