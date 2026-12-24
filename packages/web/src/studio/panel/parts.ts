/** Small parts the property panel is made of: headings, notes, buttons and name-value rows. */

import { el } from '../../dom.ts';
import { tipWhenClipped } from '../../ui/clipped-tip.ts';

/** A section heading. */
export function section(text: string): HTMLElement {
  return el('div', { class: 'studio-sec', text });
}

/** The head of a panel: what kind of thing it is and its name. */
export function head(kind: string, name: string): HTMLElement {
  return el('div', { class: 'studio-insp__head' }, [
    el('div', { class: 'studio-insp__kind', text: kind }),
    el('div', { class: 'studio-insp__name', text: name }),
  ]);
}

/** `node` with a hover tip: what the panel leaves out of its labels. */
export function withTip<T extends HTMLElement>(node: T, text: string): T {
  node.dataset.tip = text;
  return node;
}

/**
 * `node` with a tip that a keyboard user reaches too: it takes the focus (the tooltip shows on a
 * focused element) and is named by `label`, for assistive technology.
 */
export function withFocusTip<T extends HTMLElement>(node: T, text: string, label: string): T {
  node.dataset.tip = text;
  node.tabIndex = 0;
  node.setAttribute('aria-label', label);
  return node;
}

/** The tip of a section of values each clip has of its own. */
export function ownValuesTip(several: boolean): string {
  return several
    ? 'One edit sets the value in every selected clip that shows it. The clips stay independent: change one later and the others keep theirs.'
    : 'This clip’s own values: no other clip follows them.';
}

/** A note under a row. */
export function note(text: string): HTMLElement {
  return el('p', { class: 'studio-note', text });
}

/** A warning (red) with an optional button: the file that is missing, a clip that cannot be shown. */
export function problem(text: string, ...actions: HTMLElement[]): HTMLElement {
  return el('div', { class: 'studio-problem', attrs: { role: 'alert' } }, [
    el('span', { text }),
    ...actions,
  ]);
}

/** A small button; `name` is its `data-studio` for tests. */
export function button(
  text: string,
  name: string,
  onClick: () => void,
  variant: 'plain' | 'ghost' | 'danger' = 'plain',
): HTMLButtonElement {
  const node = el('button', {
    class: `btn btn--sm${variant === 'plain' ? '' : ' btn--ghost'}${variant === 'danger' ? ' btn--danger' : ''}`,
    text,
    attrs: { type: 'button', 'data-studio': name },
  });
  node.addEventListener('click', onClick);
  return node;
}

/** A row of buttons. */
export function actions(...buttons: HTMLElement[]): HTMLElement {
  return el('div', { class: 'studio-actions' }, buttons);
}

/** An `infoRow` labelled with a name the user gave: one line, the whole name its tip when cut. */
export function namedInfoRow(name: string, value: string): HTMLElement {
  const row = infoRow(name, value);
  const label = row.querySelector<HTMLElement>('.studio-row__label')!;
  label.classList.add('studio-row__label--named');
  tipWhenClipped(label);
  return row;
}

/** A row that shows a value and cannot change it: `label` then `value`. */
export function infoRow(label: string, value: string | Node): HTMLElement {
  return el('div', { class: 'studio-row studio-row--info' }, [
    el('span', { class: 'studio-row__label', text: label }),
    typeof value === 'string' ? el('span', { class: 'studio-row__value', text: value }) : value,
  ]);
}
