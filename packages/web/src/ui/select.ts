/**
 * The select component: a button that opens a listbox of options (instead of
 * the native `<select>`, whose popup takes the system's look). ↑ / ↓ move,
 * Enter or Space picks, Esc closes and returns focus to the button.
 */

import { el } from '../dom.ts';
import { icon } from './icons.ts';

export interface SelectOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

export interface SelectConfig<T extends string> {
  /** Accessible name of the button. */
  readonly label: string;
  /** Faint text before the value inside the button, e.g. "Speed". */
  readonly prefix?: string;
  readonly options: readonly SelectOption<T>[];
  readonly value: T;
  readonly small?: boolean;
  /** Value for automated tests (`data-select`). */
  readonly name: string;
  onChange(value: T): void;
}

/** Numbers the hidden texts that give a turned-off select's reason. */
let reasonIds = 0;

export class Select<T extends string> {
  readonly element: HTMLElement;
  private readonly label: string;
  private readonly button: HTMLButtonElement;
  /** The reason it is off, for screen readers (the tooltip shows it on screen). */
  private readonly reason: HTMLElement;
  private readonly valueText: HTMLElement;
  private readonly list: HTMLElement;
  private readonly items: HTMLButtonElement[] = [];
  private options: readonly SelectOption<T>[] = [];
  private current: T;
  private readonly onChange: (value: T) => void;
  private readonly onOutside = (event: PointerEvent): void => {
    if (!this.element.contains(event.target as Node)) this.close(false);
  };

  constructor(config: SelectConfig<T>) {
    this.current = config.value;
    this.onChange = config.onChange;
    this.label = config.label;
    this.reason = el('span', {
      class: 'sr-only',
      attrs: { id: `select-reason-${++reasonIds}`, hidden: '' },
    });
    this.valueText = el('span', { class: 'val' });
    this.button = el(
      'button',
      {
        class: 'select__btn',
        attrs: {
          type: 'button',
          'aria-haspopup': 'listbox',
          'aria-expanded': 'false',
          'aria-label': config.label,
        },
      },
      [
        config.prefix ? el('span', { class: 'faint', text: config.prefix }) : null,
        this.valueText,
        icon('chevron-down'),
      ],
    );
    this.list = el('div', { class: 'menu menu--listbox', attrs: { role: 'listbox' } });
    this.element = el(
      'div',
      {
        class: config.small ? 'select select--sm' : 'select',
        attrs: { 'data-select': config.name },
      },
      [this.button, this.list, this.reason],
    );
    this.button.addEventListener('click', () => (this.isOpen ? this.close(true) : this.open()));
    this.button.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        this.open();
      }
    });
    this.list.addEventListener('keydown', (event) => this.onListKey(event));
    this.setOptions(config.options);
  }

  get value(): T {
    return this.current;
  }

  private get isOpen(): boolean {
    return this.list.classList.contains('is-open');
  }

  /** Replaces the options; the value stays when it is still one of them, else the first is taken. */
  setOptions(options: readonly SelectOption<T>[]): void {
    this.options = options;
    this.items.length = 0;
    this.list.replaceChildren(
      ...options.map((option) => {
        const item = el(
          'button',
          {
            class: 'menu__item',
            attrs: { type: 'button', role: 'option', 'data-value': option.value, tabindex: '-1' },
          },
          [icon('check'), option.label],
        );
        item.querySelector('svg')?.classList.add('check');
        item.addEventListener('click', () => this.pick(option.value));
        this.items.push(item);
        return item;
      }),
    );
    if (!options.some((option) => option.value === this.current) && options[0]) {
      this.current = options[0].value;
    }
    this.render();
  }

  /**
   * Turns the select off (or on again). While off, `reason` is its tooltip,
   * on the wrapper, which then takes the pointer and the keyboard focus
   * that the disabled button no longer gets, and stands in for the button
   * for screen readers: a disabled button described by the reason.
   */
  setDisabled(disabled: boolean, reason = ''): void {
    if (disabled) this.close(false);
    this.button.disabled = disabled;
    this.element.classList.toggle('is-disabled', disabled);
    const off = disabled && reason !== '';
    this.reason.textContent = off ? reason : '';
    this.reason.toggleAttribute('hidden', !off);
    // Only one of them is the button at a time.
    if (off) this.button.setAttribute('aria-hidden', 'true');
    else this.button.removeAttribute('aria-hidden');
    const attrs: Record<string, string> = {
      'data-tip': reason,
      tabindex: '0',
      role: 'button',
      'aria-label': this.label,
      'aria-disabled': 'true',
      'aria-describedby': this.reason.id,
    };
    for (const [name, value] of Object.entries(attrs)) {
      if (off) this.element.setAttribute(name, value);
      else this.element.removeAttribute(name);
    }
  }

  /** Sets the value without calling `onChange`. */
  setValue(value: T): void {
    this.current = value;
    this.render();
  }

  private render(): void {
    const selected = this.options.find((option) => option.value === this.current);
    this.valueText.textContent = selected?.label ?? '';
    this.items.forEach((item, index) => {
      item.setAttribute('aria-selected', String(this.options[index]?.value === this.current));
    });
  }

  private open(): void {
    if (this.isOpen) return;
    const rect = this.button.getBoundingClientRect();
    this.list.style.minWidth = `${rect.width}px`;
    this.list.style.left = `${rect.left}px`;
    // Below the button, or above it when there is no room below.
    const below = window.innerHeight - rect.bottom;
    this.list.classList.add('is-open');
    const height = this.list.offsetHeight;
    const top = below >= height + 8 ? rect.bottom + 4 : Math.max(4, rect.top - height - 4);
    this.list.style.top = `${top}px`;
    this.button.setAttribute('aria-expanded', 'true');
    const index = Math.max(
      0,
      this.options.findIndex((option) => option.value === this.current),
    );
    this.items[index]?.focus();
    document.addEventListener('pointerdown', this.onOutside, true);
  }

  private close(focusButton: boolean): void {
    if (!this.isOpen) return;
    this.list.classList.remove('is-open');
    this.button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', this.onOutside, true);
    if (focusButton) this.button.focus();
  }

  private pick(value: T): void {
    this.close(true);
    if (value === this.current) return;
    this.current = value;
    this.render();
    this.onChange(value);
  }

  private onListKey(event: KeyboardEvent): void {
    const focused = this.items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = Math.min(this.items.length - 1, Math.max(0, focused + step));
      this.items[next]?.focus();
    } else if (event.key === 'Tab') {
      this.close(false);
    }
    // Enter and Space click the focused option (native button behaviour).
    event.stopPropagation();
  }

  destroy(): void {
    document.removeEventListener('pointerdown', this.onOutside, true);
  }
}
