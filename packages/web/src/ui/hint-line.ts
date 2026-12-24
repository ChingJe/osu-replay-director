/** The quiet notice of the studio: a yellow mark that explains itself, alone or before a short text. */

import { el } from '../dom.ts';
import { icon } from './icons.ts';

/** `name` is its `data-hint`. The tip shows on hover and on keyboard focus. */
export function hintMark(name: string, tip: string): HTMLElement {
  return el(
    'span',
    {
      class: 'hint-mark',
      attrs: {
        role: 'img',
        tabindex: '0',
        'aria-label': tip,
        'data-tip': tip,
        'data-hint': name,
        'data-focus-key': `hint-${name}`,
      },
    },
    [icon('triangle-alert', 'sm')],
  );
}

export function hintLine(
  name: string,
  text: string,
  tip: string,
  button: HTMLElement | null = null,
): HTMLElement {
  return el('div', { class: 'hint-line' }, [
    hintMark(name, tip),
    el('span', { class: 'hint-line__text', text }),
    button,
  ]);
}
