/** One labelled row of the export dialog's form: the label (with a "?" beside it) and the controls. */

import { el } from '../dom.ts';

/** A row of `controls` under `label`; `help`, a "?" button, goes right after the label. */
export function exportRow(label: string, controls: Node[], help?: HTMLElement): HTMLElement {
  return el('div', { class: 'export-row' }, [
    el('span', { class: 'export-row__label' }, help === undefined ? [label] : [label, help]),
    el('div', { class: 'export-row__control' }, controls),
  ]);
}
