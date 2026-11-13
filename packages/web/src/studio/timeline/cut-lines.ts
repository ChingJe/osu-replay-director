/**
 * The line the razor shows while Shift is held: where a click would cut every unlocked track. One
 * segment is drawn across each unlocked track's lane (a locked track has none, as it is not cut).
 */

import { el } from '../../dom.ts';

export class CutLines {
  /** The layer the segments are in; kept in the grid. */
  readonly element = el('div', { class: 'tl-cutlines', attrs: { 'aria-hidden': 'true' } });

  /** Draws the line at `x` (grid pixels) across the unlocked track lanes of `grid`. */
  show(grid: HTMLElement, x: number): void {
    const box = grid.getBoundingClientRect();
    const segments: HTMLElement[] = [];
    for (const lane of grid.querySelectorAll<HTMLElement>('.tl-lane[data-lane-kind]')) {
      if (lane.dataset.locked === 'true') continue;
      const laneBox = lane.getBoundingClientRect();
      if (laneBox.height === 0) continue;
      const segment = el('i', {
        class: 'tl-cutline',
        attrs: { 'data-cutline': lane.dataset.lane! },
      });
      segment.style.left = `${x}px`;
      segment.style.top = `${laneBox.top - box.top}px`;
      segment.style.height = `${laneBox.height}px`;
      segments.push(segment);
    }
    this.element.replaceChildren(...segments);
  }

  hide(): void {
    this.element.replaceChildren();
  }
}
