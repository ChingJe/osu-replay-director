/**
 * The In and Out controls in the studio's transport row, under the monitor: Mark In, Mark Out,
 * Go to In, Go to Out and Clear, with the marks and their length beside them. They do what the keys
 * do (one code path, `runStudioAction`) and read the same marks the ruler's flags and the
 * inspector's Project panel do.
 */

import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';
import type { TimelineAction } from '../../keys/timeline-keys.ts';
import type { InOut } from '../../project/project.ts';
import { formatTenths } from '../../ui/time-format.ts';

/** What the controls need of the studio. */
export interface IoControlsHost {
  /** Runs a timeline action, as its key would. */
  run(action: TimelineAction): void;
}

/** The marks as the readout words them: `IN 0:01.5 · OUT 0:09.0 · LEN 0:07.5`. */
export function markReadout(
  marks: InOut,
  end: number,
): { in: string; out: string; length: string } {
  const text = (value: number | null): string => (value === null ? '—' : formatTenths(value));
  const whole = marks.in === null && marks.out === null;
  return {
    in: text(marks.in),
    out: text(marks.out),
    length: whole ? 'whole video' : formatTenths((marks.out ?? end) - (marks.in ?? 0)),
  };
}

export class IoControls {
  readonly element: HTMLElement;
  private readonly goIn: HTMLButtonElement;
  private readonly goOut: HTMLButtonElement;
  private readonly clear: HTMLButtonElement;
  private readonly readIn: HTMLElement;
  private readonly readOut: HTMLElement;
  private readonly readLength: HTMLElement;

  constructor(host: IoControlsHost) {
    const markButton = (which: 'in' | 'out'): HTMLButtonElement => {
      const result = el(
        'button',
        {
          class: `btn btn--ghost studio-io__mark studio-io__mark--${which}`,
          attrs: {
            type: 'button',
            'data-studio': `mark-${which}`,
            'data-tip': `Set the ${which === 'in' ? 'In' : 'Out'} point at the playhead. Loop plays between In and Out; the export can write only that part.`,
            'data-tip-shortcut': which === 'in' ? 'studio.markIn' : 'studio.markOut',
          },
        },
        [
          icon(which === 'in' ? 'log-in' : 'log-out'),
          el('span', { class: 'studio-io__mid', text: which === 'in' ? 'In' : 'Out' }),
          el('span', { class: 'studio-io__long', text: which === 'in' ? 'Mark In' : 'Mark Out' }),
        ],
      );
      result.setAttribute('aria-label', which === 'in' ? 'Mark In' : 'Mark Out');
      result.addEventListener('click', () => host.run({ type: 'mark', which }));
      return result;
    };
    const iconButton = (
      name: string,
      label: string,
      shortcut: string,
      iconName: IconName,
      action: TimelineAction,
    ): HTMLButtonElement => {
      const result = el(
        'button',
        {
          class: 'icon-btn',
          attrs: {
            type: 'button',
            'aria-label': label,
            'data-tip': label,
            'data-tip-shortcut': shortcut,
            'data-studio': name,
          },
        },
        [icon(iconName)],
      );
      result.addEventListener('click', () => host.run(action));
      return result;
    };
    this.goIn = iconButton('go-in', 'Go to the In point', 'studio.goToIn', 'arrow-left-to-line', {
      type: 'goToMark',
      which: 'in',
    });
    this.goOut = iconButton(
      'go-out',
      'Go to the Out point',
      'studio.goToOut',
      'arrow-right-to-line',
      {
        type: 'goToMark',
        which: 'out',
      },
    );
    this.clear = el(
      'button',
      {
        class: 'btn btn--ghost',
        attrs: {
          type: 'button',
          'data-studio': 'io-clear',
          'data-tip': 'Clear the In and Out points',
          'data-tip-shortcut': 'studio.clearInOut',
        },
      },
      [icon('x'), el('span', { class: 'studio-io__long', text: 'Clear' })],
    );
    this.clear.setAttribute('aria-label', 'Clear In and Out');
    this.clear.addEventListener('click', () => host.run({ type: 'clearMark', which: 'both' }));
    this.readIn = el('b', { attrs: { 'data-studio': 'io-in' } });
    this.readOut = el('b', { attrs: { 'data-studio': 'io-out' } });
    this.readLength = el('b', { attrs: { 'data-studio': 'io-length' } });
    this.element = el('div', { class: 'studio-io', attrs: { 'data-studio': 'io-controls' } }, [
      markButton('in'),
      markButton('out'),
      this.goIn,
      this.goOut,
      this.clear,
      el('span', { class: 'studio-io__read' }, [
        el('span', { class: 'studio-io__marks' }, [
          el('span', { class: 'studio-io__in', text: 'IN ' }),
          this.readIn,
          ' · ',
          el('span', { class: 'studio-io__out', text: 'OUT ' }),
          this.readOut,
          ' · ',
        ]),
        'LEN ',
        this.readLength,
      ]),
    ]);
  }

  /** Shows `marks` of a video that ends at `end` (ms): the readout, and which buttons can act. */
  update(marks: InOut, end: number): void {
    const read = markReadout(marks, end);
    for (const [node, text] of [
      [this.readIn, read.in],
      [this.readOut, read.out],
      [this.readLength, read.length],
    ] as const) {
      if (node.textContent !== text) node.textContent = text;
    }
    this.goIn.disabled = marks.in === null;
    this.goOut.disabled = marks.out === null;
    this.clear.disabled = marks.in === null && marks.out === null;
  }
}
