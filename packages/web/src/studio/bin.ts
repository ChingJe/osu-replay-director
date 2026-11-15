/**
 * A section of the library panel that folds like a bin of a video editor's project panel: a head
 * with a triangle, the name, a count and the section's own buttons, and the rows under it. A press
 * on the head opens or folds it; which sections the user folded is kept for this computer
 * (`StudioLayoutPrefs.closedBins`), so that the panel is drawn again, or the app started again,
 * as it was left.
 */

import { el } from '../dom.ts';
import { helpButton } from '../help/help-button.ts';
import { icon } from '../ui/icons.ts';

/** Where the folded sections are kept. */
export interface BinState {
  isOpen(id: string): boolean;
  setOpen(id: string, open: boolean): void;
}

export interface BinSpec {
  /** Names the section in the remembered state and in `data-bin`; unique in the panel. */
  readonly id: string;
  readonly title: string;
  /** What it holds, shown after the title: a number of rows. */
  readonly count?: number;
  /** The section's own buttons, at the right of its head. */
  readonly actions?: readonly HTMLElement[];
  /** The help topic its "?" opens. */
  readonly help?: string;
}

/** Whether a press at `target` is on one of the head's own controls rather than on the head. */
function onControl(target: EventTarget | null, head: HTMLElement): boolean {
  const control = target instanceof Element ? target.closest('button, a, input') : null;
  return control !== null && control !== head;
}

/** The head and the body of a section: put them one after the other in the panel. */
export function bin(state: BinState, spec: BinSpec, rows: readonly HTMLElement[]): HTMLElement[] {
  const open = state.isOpen(spec.id);
  const head = el(
    'div',
    {
      class: 'studio-bin__head',
      attrs: {
        role: 'button',
        tabindex: '0',
        'aria-expanded': String(open),
        'data-bin': spec.id,
      },
    },
    [
      icon('chevron-down', 'sm'),
      el('span', { class: 'studio-bin__name', text: spec.title }),
      ...(spec.count === undefined
        ? []
        : [el('span', { class: 'studio-bin__count', text: String(spec.count) })]),
      el('span', { class: 'studio-bin__spacer' }),
      ...(spec.actions ?? []),
      ...(spec.help === undefined ? [] : [helpButton(spec.help)]),
    ],
  );
  const body = el('div', { class: 'studio-bin__body', attrs: { 'data-bin-body': spec.id } }, [
    ...rows,
  ]);
  body.toggleAttribute('hidden', !open);
  const toggle = (): void => {
    const next = body.hasAttribute('hidden');
    body.toggleAttribute('hidden', !next);
    head.setAttribute('aria-expanded', String(next));
    state.setOpen(spec.id, next);
  };
  head.addEventListener('click', (event) => {
    if (!onControl(event.target, head)) toggle();
  });
  head.addEventListener('keydown', (event) => {
    if (event.target !== head || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    toggle();
  });
  return [head, body];
}
