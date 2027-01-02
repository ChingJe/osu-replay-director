/** `Compare with…` in the studio's header, on a project of one play: it is the first to go when the header is full. */

import { el } from '../../dom.ts';
import type { StudioState } from '../../project/studio-state.ts';

export class CompareButton {
  readonly element: HTMLElement;
  private readonly button: HTMLButtonElement;
  private readonly stop: () => void;
  private readonly sized: ResizeObserver | null;
  private cutAt: { bar: number; short: number } | null = null;
  private barSeen = false;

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
    // reached by Tab. Cut, it takes no room, so it comes back only once the header has grown by
    // what it lacked: else it would be cut and shown by turns.
    this.sized =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.measure());
    this.sized?.observe(this.element);
  }

  private measure(): void {
    const bar = this.element.parentElement;
    if (bar !== null && !this.barSeen) {
      this.barSeen = true;
      this.sized?.observe(bar);
    }
    if (bar === null || this.element.getClientRects().length === 0) {
      this.cut(null);
      return;
    }
    if (this.cutAt !== null) {
      if (bar.clientWidth < this.cutAt.bar + this.cutAt.short) return;
      // Measured again at once: where the header lacks more than that, the width stays 0, and no
      // observer tells of it.
      this.cut(null);
    }
    const span = this.element.getBoundingClientRect();
    if (this.button.getBoundingClientRect().top < span.bottom) return;
    const gap = Number.parseFloat(getComputedStyle(this.button).marginInlineStart) || 0;
    this.cut({ bar: bar.clientWidth, short: this.button.offsetWidth + gap - span.width });
  }

  private cut(at: { bar: number; short: number } | null): void {
    this.cutAt = at;
    this.button.classList.toggle('is-cut', at !== null);
  }

  dispose(): void {
    this.stop();
    this.sized?.disconnect();
  }
}
