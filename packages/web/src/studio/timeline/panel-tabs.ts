/** The tabs at the left of the timeline panel's head: Timeline and Mixer (the mixer takes the panel's whole area). */

import { el } from '../../dom.ts';

export type PanelView = 'timeline' | 'mixer';

const TABS: readonly { readonly view: PanelView; readonly label: string }[] = [
  { view: 'timeline', label: 'Timeline' },
  { view: 'mixer', label: 'Mixer' },
];

export class PanelTabs {
  readonly element: HTMLElement;
  private current: PanelView;
  private readonly buttons = new Map<PanelView, HTMLButtonElement>();
  private readonly changed: (view: PanelView) => void;

  constructor(initial: PanelView, changed: (view: PanelView) => void) {
    this.current = initial;
    this.changed = changed;
    this.element = el('div', { class: 'studio-tabs', attrs: { role: 'tablist' } });
    for (const { view, label } of TABS) {
      const button = el('button', {
        class: 'studio-tab',
        text: label,
        attrs: { type: 'button', role: 'tab', 'data-tl-tab': view },
      });
      button.addEventListener('click', () => this.set(view));
      this.buttons.set(view, button);
      this.element.append(button);
    }
    this.draw();
  }

  get view(): PanelView {
    return this.current;
  }

  /** Shows `view`; the owner is told when it is another one than shown. */
  set(view: PanelView): void {
    if (view === this.current) return;
    this.current = view;
    this.draw();
    this.changed(view);
  }

  private draw(): void {
    for (const [view, button] of this.buttons) {
      button.setAttribute('aria-selected', String(view === this.current));
    }
  }
}
