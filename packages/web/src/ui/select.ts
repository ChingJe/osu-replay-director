/**
 * The select component: a button that opens a listbox of options (instead of
 * the native `<select>`, whose popup takes the system's look). ↑ / ↓ move,
 * Home / End go to the first or last option, Enter or Space picks, Esc closes
 * and returns focus to the button. A click elsewhere or leaving the window
 * closes it too. A list taller than the room in the window scrolls.
 */

import { el } from '../dom.ts';
import { closeWhenLeft } from './dismiss.ts';
import { icon } from './icons.ts';
import { focusItem, placeVertically } from './popup-place.ts';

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
  /** The option selected; null selects none (a value that differs between the things shown). */
  readonly value: T | null;
  readonly small?: boolean;
  /** Value for automated tests (`data-select`). */
  readonly name: string;
  onChange(value: T): void;
}

export class Select<T extends string> {
  readonly element: HTMLElement;
  private readonly button: HTMLButtonElement;
  private readonly valueText: HTMLElement;
  private readonly list: HTMLElement;
  private readonly items: HTMLButtonElement[] = [];
  private options: readonly SelectOption<T>[] = [];
  private current: T | null;
  private readonly onChange: (value: T) => void;
  /** Ends the listeners that close the open list; null while closed. */
  private dismiss: AbortController | null = null;

  /** Greys the button out, with `reason` as its tooltip; `null` makes it usable again. */
  disable(reason: string | null): void {
    this.button.disabled = reason !== null;
    if (reason === null) this.button.removeAttribute('data-tip');
    else this.button.dataset.tip = reason;
  }

  constructor(config: SelectConfig<T>) {
    this.current = config.value;
    this.onChange = config.onChange;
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
      [this.button, this.list],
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

  get value(): T | null {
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
          [icon('check'), el('span', { class: 'menu__label', text: option.label })],
        );
        // A label too long for the list is cut short; the whole of it shows on hover.
        item.dataset.tip = option.label;
        item.querySelector('svg')?.classList.add('check');
        item.addEventListener('click', () => this.pick(option.value));
        this.items.push(item);
        return item;
      }),
    );
    if (
      this.current !== null &&
      !options.some((option) => option.value === this.current) &&
      options[0]
    ) {
      this.current = options[0].value;
    }
    this.render();
  }

  /** Sets the value without calling `onChange`. */
  setValue(value: T | null): void {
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
    // Measured at the left edge, where nothing narrows it.
    this.list.style.left = '0px';
    this.list.classList.add('is-open');
    // Under the button's left edge, moved left as far as it needs to stay in the window: a
    // narrow button near the right edge has a list wider than itself.
    const width = this.list.offsetWidth;
    this.list.style.left = `${Math.max(4, Math.min(rect.left, window.innerWidth - width - 4))}px`;
    // Below the button, or above it when there is more room there; a long list scrolls.
    placeVertically(this.list, rect);
    this.button.setAttribute('aria-expanded', 'true');
    const index = Math.max(
      0,
      this.options.findIndex((option) => option.value === this.current),
    );
    this.list.scrollTop = 0;
    focusItem(this.list, this.items[index]);
    this.dismiss = new AbortController();
    closeWhenLeft(
      (target) => this.element.contains(target),
      // Leaving the window gives the keyboard back to the button, so that the keys reach the
      // page again on the way back; a press elsewhere moves the focus by itself.
      (cause) => this.close(cause === 'blur' && this.list.contains(document.activeElement)),
      this.dismiss.signal,
    );
  }

  private close(focusButton: boolean): void {
    if (!this.isOpen) return;
    this.list.classList.remove('is-open');
    this.button.setAttribute('aria-expanded', 'false');
    this.dismiss?.abort();
    this.dismiss = null;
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
      focusItem(this.list, this.items[next]);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      focusItem(this.list, this.items[event.key === 'Home' ? 0 : this.items.length - 1]);
    } else if (event.key === 'Tab') {
      this.close(false);
    }
    // Enter and Space click the focused option (native button behaviour).
    event.stopPropagation();
  }

  destroy(): void {
    this.dismiss?.abort();
    this.dismiss = null;
  }
}
