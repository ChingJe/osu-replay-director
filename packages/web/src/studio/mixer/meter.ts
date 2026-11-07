/** A level meter: a bar that follows the peak and a mark that holds the highest one for a moment. */

import { el } from '../../dom.ts';
import { MeterState } from './mixer-model.ts';

export class Meter {
  readonly element: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly hold: HTMLElement;
  private readonly state = new MeterState();

  /** `name` is `data-meter` for the tests. */
  constructor(name: string, label: string) {
    this.bar = el('b');
    this.hold = el('i');
    this.element = el(
      'div',
      { class: 'mx-meter', attrs: { 'data-meter': name, role: 'meter', 'aria-label': label } },
      [this.bar, this.hold],
    );
    this.draw();
  }

  /** Moves on to `now` (ms) with the linear `peak` heard; null: nothing sounds, the meter falls to zero at once. */
  update(now: number, peak: number | null): void {
    if (peak === null) this.state.reset();
    else this.state.update(now, peak);
    this.draw();
  }

  private draw(): void {
    const { bar, hold } = this.state;
    this.bar.style.height = `${(bar * 100).toFixed(1)}%`;
    this.hold.style.bottom = `${(hold * 100).toFixed(1)}%`;
    this.hold.hidden = hold <= 0;
    this.element.dataset.level = bar.toFixed(3);
  }
}
