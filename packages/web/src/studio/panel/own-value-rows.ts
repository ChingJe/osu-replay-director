/** The rows of the values a clip shows in place of the data's: the inspector's Player and Beatmap sections. */

import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import { withTip } from './parts.ts';

export function allSame(values: readonly unknown[]): boolean {
  return values.every((value) => JSON.stringify(value) === JSON.stringify(values[0]));
}

export interface ValueTextConfig<T> {
  /** The `data-field` of the input. */
  readonly name: string;
  readonly label: string;
  /** The clip's own value as text; empty when it follows the data. */
  readonly typed: string;
  /** The data's value as text; empty when it has none. */
  readonly hint: string;
  readonly mixed: boolean;
  readonly number: boolean;
  readonly maxLength: number;
  /** Undefined: not a value of the field. */
  parse(raw: string): T | undefined;
  write(value: T): void;
  reset(): void;
}

/**
 * Empty follows the data. A text that is not a value of the field is put back as it was; what was
 * last kept is remembered, so that leaving the field again (Enter, then the blur) changes nothing
 * a second time.
 */
export function valueTextControl<T>(config: ValueTextConfig<T>): HTMLElement {
  const { mixed, hint } = config;
  let kept = config.typed;
  const input = el('input', {
    class: mixed ? 'is-mixed' : '',
    attrs: {
      type: 'text',
      value: kept,
      placeholder: mixed ? 'Mixed' : hint === '' ? '—' : hint,
      maxlength: String(config.maxLength),
      'aria-label': config.label,
      'data-field': config.name,
    },
  });
  const done = (): void => {
    // A field drawn over (its text given to the one that replaced it) commits nothing.
    if (!input.isConnected || 'replaced' in input.dataset) return;
    const raw = input.value.trim();
    if (raw === kept) {
      input.value = kept;
      return;
    }
    if (raw === '') {
      kept = '';
      config.reset();
      return;
    }
    const value = config.parse(raw);
    if (value === undefined) {
      input.value = kept;
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    input.removeAttribute('aria-invalid');
    kept = raw;
    config.write(value);
  };
  input.addEventListener('change', done);
  input.addEventListener('blur', done);
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key !== 'Enter') return;
    done();
    input.blur();
  });
  return el('label', { class: `input input--sm${config.number ? ' studio-num' : ''}` }, [input]);
}

export interface OwnValueRowConfig {
  /** The `data-prop` of the row (`player:name`). */
  readonly prop: string;
  readonly label: string;
  readonly control: HTMLElement;
  readonly below?: HTMLElement | null;
  /** Whether a clip has a value of its own here: the label is marked and the reset is offered. */
  readonly typed: boolean;
  readonly reset: () => void;
  readonly resetName: string;
  readonly resetTip: string;
  readonly tip: string;
  /** Why the row cannot be used; null when it can. */
  readonly off?: string | null;
}

/** One value's row: its label, its control and the reset that gives the data's value back. */
export function ownValueRow(config: OwnValueRowConfig): HTMLElement {
  const { prop, label, control, typed } = config;
  const off = config.off ?? null;
  const resetButton = el('button', {
    class: 'icon-btn icon-btn--sm player-reset',
    attrs: {
      type: 'button',
      'aria-label': `Reset ${label}`,
      'data-tip': config.resetTip,
      'data-studio': config.resetName,
    },
  });
  resetButton.append(icon('rotate-ccw', 'sm'));
  resetButton.style.visibility = typed ? 'visible' : 'hidden';
  resetButton.addEventListener('click', config.reset);
  if (off !== null) {
    for (const part of [...control.querySelectorAll<HTMLInputElement>('input'), resetButton]) {
      part.disabled = true;
      part.dataset.tip = off;
    }
  }
  const main = el('div', { class: 'studio-row studio-row--player' }, [
    el('span', { class: 'studio-row__label', text: label }),
    control,
    resetButton,
  ]);
  return withTip(
    el(
      'div',
      {
        class: `studio-player-field${typed ? ' studio-player-field--edited' : ''}${off === null ? '' : ' studio-data--off'}`,
        attrs: { 'data-prop': prop, 'data-focus-key': prop },
      },
      [main, config.below ?? null],
    ),
    off ?? config.tip,
  );
}
