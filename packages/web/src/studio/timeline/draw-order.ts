/**
 * The Draw order list: every video track from the front-most to the backmost as the video draws
 * them, with the track's place in the list (V#), its group and a field for its draw priority
 * (an integer from -99 to 99; empty or 0: by its place). It is a popover of the timeline's
 * toolbar; a priority typed here is an edit like the one in the track's own settings.
 */

import { drawOrder } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { attachScrub, isScrubbing } from '../../ui/number-scrub.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { orderInfos, trackLabel } from './model.ts';

export class DrawOrderList {
  readonly element: HTMLElement;
  private readonly body: HTMLElement;
  private readonly state: StudioState;

  constructor(state: StudioState) {
    this.state = state;
    this.body = el('div', { class: 'tl-order__body' });
    this.element = el(
      'div',
      {
        class: 'tl-order',
        attrs: { 'data-studio': 'draw-order', role: 'dialog', 'aria-label': 'Draw order' },
      },
      [
        el('div', { class: 'tl-order__head', text: 'Draw order' }),
        el('div', {
          class: 'tl-order__note',
          text: 'Front-most first. A priority draws a track in front of every track without one (positive) or behind them (negative), whatever its place in the list.',
        }),
        this.body,
      ],
    );
    this.element.hidden = true;
    this.body.addEventListener('change', (event) => this.changed(event));
    this.body.addEventListener('click', (event) => {
      const reset = (event.target as Element).closest<HTMLElement>('[data-reset]');
      if (reset) this.set(reset.dataset.reset!, null);
    });
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  toggle(open = !this.open): void {
    this.element.hidden = !open;
    if (open) this.update();
  }

  private set(track: string, priority: number | null): void {
    this.state.edit({ op: 'setTrack', track, patch: { priority } });
  }

  private changed(event: Event): void {
    const input = event.target as HTMLInputElement;
    const track = input.dataset.priority;
    if (track === undefined) return;
    const text = input.value.trim();
    if (text === '') {
      this.set(track, null);
      return;
    }
    const value = Number(text);
    if (!Number.isInteger(value) || value < -99 || value > 99) {
      this.state.say('A draw priority is a whole number from -99 to 99 (empty or 0: by position).');
      this.update();
      return;
    }
    this.set(track, value === 0 ? null : value);
  }

  /** Draws the list again for the project. */
  update(): void {
    // A field being dragged is not drawn over: it would end the drag.
    if (!this.open || isScrubbing()) return;
    const timeline = this.state.timeline;
    const infos = orderInfos(timeline);
    const groups = new Map(timeline.groups.map((group) => [group.id, group.name]));
    const rows = [...drawOrder(timeline)].reverse().map((index) => {
      const track = timeline.video[index]!;
      const info = infos.get(track.id)!;
      const field = el('input', {
        class: 'tl-order__field',
        attrs: {
          type: 'number',
          min: '-99',
          max: '99',
          step: '1',
          placeholder: info.fromGroup === null ? '—' : String(info.effective),
          'data-priority': track.id,
          'aria-label': `Draw priority of ${trackLabel('video', index)}`,
        },
      });
      field.value = track.priority === null ? '' : String(track.priority);
      // Dragged sideways, a priority is a step for every 4 pixels (0 is no priority).
      attachScrub(
        field,
        {
          perPixel: 0.25,
          min: -99,
          max: 99,
          decimals: 0,
          live: (value) =>
            this.state.previewEdit({
              op: 'setTrack',
              track: track.id,
              patch: { priority: value === 0 ? null : value },
            }),
          end: () => {
            this.state.finish(`Priority of ${trackLabel('video', index)}`);
          },
          cancel: () => this.state.cancel(),
        },
        () => undefined,
      );
      return el('div', { class: 'tl-order__row', attrs: { 'data-order-row': track.id } }, [
        el('b', { class: 'tl-order__rank', text: String(info.rank) }),
        el('span', {
          class: 'tl-order__track',
          text: `${trackLabel('video', index)} ${track.name}`.trim(),
        }),
        el('span', {
          class: 'tl-order__group',
          text: track.group === null ? '' : (groups.get(track.group) ?? ''),
        }),
        field,
        el('button', {
          class: 'btn btn--ghost btn--sm',
          text: 'Reset',
          attrs: { type: 'button', 'data-reset': track.id },
        }),
      ]);
    });
    this.body.replaceChildren(...rows);
  }
}
