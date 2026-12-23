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
  body.append(el('span', { class: 'spinner' }));
  return () => {
    done = true;
    close();
  };
}
