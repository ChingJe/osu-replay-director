/** A small button of the studio's bars: its label, tip, name for tests, action and key. */

import { el } from '../dom.ts';

export function toolButton(
  label: string,
  tip: string,
  name: string,
  action: () => void,
  kbd?: string,
): HTMLButtonElement {
  const button = el('button', {
    class: 'btn btn--ghost btn--sm',
    text: label,
    attrs: {
      type: 'button',
      'data-tip': tip,
      'data-studio': name,
      ...(kbd === undefined
        ? {}
        : kbd.startsWith('player.')
          ? { 'data-tip-shortcut': kbd }
          : { 'data-kbd': kbd }),
    },
  });
  button.addEventListener('click', action);
  return button;
}
