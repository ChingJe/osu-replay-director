/** A small button of the studio's bars: its label, tip, name for tests, action and key. */

import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';

/** A small button; with `iconName` it is an icon with its name beside it (`tl-tool`). */
export function toolButton(
  label: string,
  tip: string,
  name: string,
  action: () => void,
  kbd?: string,
  iconName?: IconName,
): HTMLButtonElement {
  const button = el('button', {
    class: `btn btn--ghost btn--sm${iconName === undefined ? '' : ' tl-tool'}`,
    ...(iconName === undefined ? { text: label } : {}),
    attrs: {
      'aria-label': label,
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
  if (iconName !== undefined) {
    button.append(icon(iconName, 'sm'), el('span', { class: 'tl-tool__label', text: label }));
  }
  button.addEventListener('click', action);
  return button;
}
