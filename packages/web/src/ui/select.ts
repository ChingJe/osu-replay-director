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

/** A checkbox under the options, after a separator (the skin menu's "Ignore beatmap skin"). */
export interface SelectFooter {
  readonly label: string;
  readonly checked: boolean;
  /** What the checkbox stands for differs between the things it is for: a half tick, and a click turns it on. */
  readonly mixed?: boolean;
  /** Hover text. */
  readonly tip?: string;
  /** Value for automated tests (`data-footer`). */
  readonly name: string;
  onToggle(checked: boolean): void;
}

export interface SelectConfig<T extends string> {
  /** Accessible name of the button. */
  readonly label: string;
  /** Faint text before the value inside the button, e.g. "Speed". */
  readonly prefix?: string;
  readonly options: readonly SelectOption<T>[];
  /** The option selected; null selects none (a value that differs between the things shown). */
  readonly value: T | null;
  /** What the button says while none is selected (`Mixed` for a value that differs); empty when absent. */
  readonly emptyLabel?: string;
  readonly small?: boolean;
  /** Hover text of the button while the value fits it (a value cut short shows whole instead). */
  readonly tip?: string;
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
  private optionNodes: HTMLElement[] = [];
  private footer: SelectFooter | null = null;
  private footerItem: HTMLButtonElement | null = null;
  private current: T | null;
  private readonly onChange: (value: T) => void;
  private readonly emptyLabel: string;
  private readonly tip: string | undefined;
  /** Ends the listeners that close the open list; null while closed. */
  private dismiss: AbortController | null = null;

  /** Greys the button out, with `reason` as its tooltip (an empty one: no tooltip); `null` makes it usable again. */
  disable(reason: string | null): void {
    this.button.disabled = reason !== null;
    const text = reason === null ? this.tip : reason === '' ? undefined : reason;
    if (text !== undefined) this.button.dataset.tip = text;
    else this.button.removeAttribute('data-tip');
  }

  constructor(config: SelectConfig<T>) {
    this.current = config.value;
    this.emptyLabel = config.emptyLabel ?? '';
    this.tip = config.tip;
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
    if (this.tip !== undefined) this.button.dataset.tip = this.tip;
    this.list = el('div', { class: 'menu menu--listbox', attrs: { role: 'listbox' } });
    this.element = el(
      'div',
      {
        class: config.small ? 'select select--sm' : 'select',
        attrs: { 'data-select': config.name },
      },
      [this.button, this.list],
    );
    // A name cut short in the button shows whole on hover (the tooltip reads the tip as the pointer
    // arrives, so it is set here, before the event reaches it). A disabled button keeps its reason.
    this.button.addEventListener('pointerover', () => {
      if (this.button.disabled) return;
      if (this.valueText.scrollWidth > this.valueText.clientWidth) {
        this.button.dataset.tip = this.valueText.textContent ?? '';
      } else if (this.tip !== undefined) this.button.dataset.tip = this.tip;
      else delete this.button.dataset.tip;
    });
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

  /** Shows a checkbox at the bottom of the list, or none (`null`). */
  setFooter(footer: SelectFooter | null): void {
    this.footer = footer;
    this.fill();
  }

  /** Every item the keys move over: the options, then the footer's checkbox. */
  private get navItems(): HTMLButtonElement[] {
    return this.footerItem === null ? this.items : [...this.items, this.footerItem];
  }

  /** Replaces the options; the value stays when it is still one of them, else the first is taken. */
  setOptions(options: readonly SelectOption<T>[]): void {
    this.options = options;
    this.items.length = 0;
    const children = options.map((option) => {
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
    });
    this.optionNodes = children;
    this.fill();
    if (
      this.current !== null &&
      !options.some((option) => option.value === this.current) &&
      options[0]
    ) {
      this.current = options[0].value;
    }
    this.render();
  }

  /** The list's children: the options, then a separator and the footer's checkbox when there is one. */
  private fill(): void {
    this.footerItem = null;
    const footer = this.footer;
    const extra: HTMLElement[] = [];
    if (footer !== null) {
      const item = el(
        'button',
        {
          class: 'menu__item',
          attrs: {
            type: 'button',
            role: 'menuitemcheckbox',
            'aria-checked': footer.mixed === true ? 'mixed' : String(footer.checked),
            'data-footer': footer.name,
            tabindex: '-1',
          },
        },
        [icon('check'), el('span', { class: 'menu__label', text: footer.label })],
      );
      item.querySelector('svg')?.classList.add('check');
      if (footer.tip !== undefined) item.dataset.tip = footer.tip;
      item.addEventListener('click', () => {
        this.close(true);
        footer.onToggle(!footer.checked);
      });
      this.footerItem = item;
      extra.push(el('div', { class: 'menu__sep' }), item);
    }
    this.list.replaceChildren(...this.optionNodes, ...extra);
  }

  /** Sets the value without calling `onChange`. */
  setValue(value: T | null): void {
    this.current = value;
    this.render();
  }

  private render(): void {
    const selected = this.options.find((option) => option.value === this.current);
    this.valueText.textContent = selected?.label ?? this.emptyLabel;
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
    const nav = this.navItems;
    const focused = nav.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = Math.min(nav.length - 1, Math.max(0, focused + step));
      focusItem(this.list, nav[next]);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      focusItem(this.list, nav[event.key === 'Home' ? 0 : nav.length - 1]);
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
