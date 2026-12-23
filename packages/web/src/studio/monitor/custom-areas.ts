import type { CoveredSides } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { MOST_COVERED, SIDES } from '../../geometry/platform-areas.ts';

export interface CustomAreasHost {
  /** Null until they were chosen once. */
  custom(): CoveredSides | null;
  setCustom(sides: CoveredSides): void;
}

const NAMES = { top: 'Top', bottom: 'Bottom', left: 'Left', right: 'Right' } as const;

/** The four numbers of the covered areas a person sets, in pixels of a 1080 × 1920 video. */
export class CustomAreasFields {
  readonly element: HTMLElement;
  private readonly host: CustomAreasHost;
  private readonly inputs: Readonly<Record<keyof CoveredSides, HTMLInputElement>>;

  constructor(host: CustomAreasHost) {
    this.host = host;
    const field = (side: keyof CoveredSides): HTMLInputElement => {
      const input = el('input', {
        attrs: {
          type: 'number',
          min: '0',
          max: String(MOST_COVERED[side]),
          step: '1',
          'aria-label': NAMES[side],
          'data-covered': side,
        },
      });
      input.addEventListener('change', () => this.take(side));
      return input;
    };
    this.inputs = {
      top: field('top'),
      bottom: field('bottom'),
      left: field('left'),
      right: field('right'),
    };
    this.element = el(
      'div',
      { class: 'studio-covered-fields' },
      SIDES.map((side) =>
        el('label', { class: 'input input--sm studio-num' }, [
          el('span', { class: 'studio-num__prefix', text: NAMES[side] }),
          this.inputs[side],
        ]),
      ),
    );
    this.show();
  }

  show(): void {
    const sides = this.host.custom();
    if (sides === null) return;
    for (const side of SIDES) this.inputs[side].value = String(sides[side]);
  }

  /** A field that is empty, or holds no number, goes back to what it was. */
  private take(side: keyof CoveredSides): void {
    const sides = this.host.custom();
    const typed = this.inputs[side].value.trim();
    const value = Math.round(Number(typed));
    if (sides !== null && typed !== '' && Number.isFinite(value)) {
      const kept = Math.min(MOST_COVERED[side], Math.max(0, value));
      if (kept !== sides[side]) this.host.setCustom({ ...sides, [side]: kept });
    }
    this.show();
  }
}
