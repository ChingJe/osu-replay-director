/**
 * Small parts the timeline's views share: a header button and a node placed on the time axis.
 */

import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';

/** A small header button: `act` is what a click does (`data-act`), `pressed` its state. */
export function button(
  act: string,
  name: IconName | null,
  tip: string,
  extra: Record<string, string> = {},
  pressed = false,
  text?: string,
): HTMLButtonElement {
  const node = el(
    'button',
    {
      class: 'tl-btn',
      attrs: {
        type: 'button',
        'data-act': act,
        'data-focus-key': act,
        'data-tip': tip,
        'aria-label': tip,
        'aria-pressed': String(pressed),
        ...extra,
      },
    },
    [name === null ? null : icon(name, 'sm'), text === undefined ? null : el('span', { text })],
  );
  return node;
}

/** Puts `node` at `left` px with `width` px (at least 1) on a lane. */
export function place(node: HTMLElement, left: number, width: number): HTMLElement {
  node.style.left = `${left}px`;
  node.style.width = `${Math.max(1, width)}px`;
  return node;
}
