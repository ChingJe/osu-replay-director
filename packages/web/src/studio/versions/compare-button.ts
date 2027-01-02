/** `Compare with…` in the studio's header, on a project of one play: it is the first to go when the header is full. */

import { el } from '../../dom.ts';
import type { StudioState } from '../../project/studio-state.ts';

export class CompareButton {
  readonly element: HTMLElement;
  private readonly button: HTMLButtonElement;
  private readonly stop: () => void;
  private readonly sized: ResizeObserver | null;

  constructor(state: StudioState, compare: () => void) {
    this.button = el('button', {
      class: 'btn btn--sm',
      text: 'Compare with…',
      attrs: { type: 'button', 'data-studio': 'compare' },
    });
    this.button.addEventListener('click', () => compare());
    this.element = el('span', { class: 'studio-compare' }, [this.button]);
    const shown = (): void => {
      this.element.hidden = state.timeline.others !== undefined;
    };
    shown();
    this.stop = state.subscribe((change) => {
      if (change === 'project') shown();
    });
    // Cut by a full header, the button is out of sight (on a line of its own) but could still be
    // reached by Tab.
    this.sized =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            const { top } = this.button.getBoundingClientRect();
            this.button.classList.toggle(
              'is-cut',
              top >= this.element.getBoundingClientRect().bottom,
            );
          });
    this.sized?.observe(this.element);
  }

  dispose(): void {
    this.stop();
    this.sized?.disconnect();
  }
}
