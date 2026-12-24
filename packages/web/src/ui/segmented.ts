/**
 * The segmented control: one of a few short options, set at once
 * (`role="radiogroup"`). ← / → move to the next option and pick it.
 */

import { el } from '../dom.ts';
import { tipWhenClipped } from './clipped-tip.ts';

export interface SegmentedConfig<T extends string> {
  /** Accessible name of the group. */
  readonly label: string;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  /** The option selected; null selects none (a value that differs between the things shown). */
  readonly value: T | null;
  /** Value for automated tests (`data-segmented`). */
  readonly name: string;
  /** Whether choosing the option already selected is a choice too. */
  readonly again?: boolean;
  onChange(value: T): void;
}

export class Segmented<T extends string> {
  readonly element: HTMLElement;
  private readonly buttons: HTMLButtonElement[];
  private readonly values: readonly T[];
  private current: T | null;

  constructor(config: SegmentedConfig<T>) {
    this.current = config.value;
    this.values = config.options.map((option) => option.value);
    this.buttons = config.options.map((option) => {
      const button = el('button', {
        attrs: {
          type: 'button',
          role: 'radio',
          'data-value': option.value,
          'data-focus-key': option.value,
        },
        text: option.label,
      });
      button.addEventListener('click', () => {
        if (config.again === true && option.value === this.current) config.onChange(option.value);
        else this.pick(option.value, config.onChange);
      });
      tipWhenClipped(button, option.label);
      return button;
    });
    this.element = el(
      'div',
      {
        class: 'segmented',
        attrs: {
          role: 'radiogroup',
          'aria-label': config.label,
          'data-segmented': config.name,
          'data-focus-key': config.name,
        },
      },
      this.buttons,
    );
    this.element.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      // Keeps the player's arrow keys from seeking as well.
      event.stopPropagation();
      const step = event.key === 'ArrowRight' ? 1 : -1;
      const index = this.current === null ? -1 : this.values.indexOf(this.current);
      const next = this.values[Math.min(this.values.length - 1, Math.max(0, index + step))]!;
      this.pick(next, config.onChange);
      this.buttons[this.values.indexOf(next)]?.focus();
    });
    this.render();
  }

  /** Greys the options out, with `reason` as the tooltip; `null` makes them usable again. */
  disable(reason: string | null): void {
    for (const button of this.buttons) button.disabled = reason !== null;
    if (reason === null) delete this.element.dataset.tip;
    else this.element.dataset.tip = reason;
  }

  /** Sets the value without calling `onChange`. */
  setValue(value: T | null): void {
    this.current = value;
    this.render();
  }

  private pick(value: T, onChange: (value: T) => void): void {
    if (value === this.current) return;
    this.current = value;
    this.render();
    onChange(value);
  }

  private render(): void {
    this.buttons.forEach((button, index) => {
      const checked = this.values[index] === this.current;
      button.setAttribute('aria-checked', String(checked));
      // Roving focus: only the checked option is a tab stop.
      button.tabIndex = checked || (this.current === null && index === 0) ? 0 : -1;
    });
  }
}
