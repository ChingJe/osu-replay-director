/**
 * A menu that drops down from a button (for example a settings menu): the
 * items are buttons; ↑ / ↓ move between them, Enter runs one. Esc, a click
 * elsewhere or leaving the window closes the menu; Esc and leaving the window
 * return the focus to the button.
 */

import { el } from '../dom.ts';
import { closeWhenLeft } from './dismiss.ts';
import { icon } from './icons.ts';
import type { IconName } from './icons.ts';

export interface DropdownItem {
  label: string;
  icon: IconName;
  /** For tests (`data-item`). */
  name: string;
  run(): void;
  /** Shown but not usable (a feature that comes later); `note` says why. */
  disabled?: boolean;
  note?: string;
  /** Destroys something (Delete): drawn in the danger colour. */
  danger?: boolean;
}

/** Makes `button` open a menu of `items` below it, right-aligned. */
export function attachDropdown(button: HTMLButtonElement, items: readonly DropdownItem[]): void {
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  let close: (() => void) | null = null;
  button.addEventListener('click', () => {
    if (close) {
      close();
      return;
    }
    const entries = items.map((item) => {
      const entry = el(
        'button',
        {
          class: item.danger ? 'menu__item menu__item--danger' : 'menu__item',
          attrs: { type: 'button', role: 'menuitem', 'data-item': item.name },
        },
        [
          icon(item.icon),
          item.label,
          item.note ? el('span', { class: 'shortcut', text: item.note }) : null,
        ],
      );
      if (item.disabled) entry.setAttribute('aria-disabled', 'true');
      entry.addEventListener('click', () => {
        if (item.disabled) return;
        close?.();
        item.run();
      });
      return entry;
    });
    const menu = el('div', { class: 'menu is-open', attrs: { role: 'menu' } }, entries);
    document.body.append(menu);
    const rect = button.getBoundingClientRect();
    menu.style.top = `${rect.bottom + 4}px`;
    menu.style.left = `${Math.max(8, rect.right - menu.offsetWidth)}px`;
    const lifetime = new AbortController();
    const listen = { signal: lifetime.signal };
    close = () => {
      lifetime.abort();
      menu.remove();
      button.setAttribute('aria-expanded', 'false');
      close = null;
    };
    closeWhenLeft(
      (target) => menu.contains(target) || button.contains(target),
      (cause) => {
        // Leaving the window gives the keyboard back to the button; a press elsewhere moves
        // the focus by itself.
        const returnFocus = cause === 'blur' && menu.contains(document.activeElement);
        close?.();
        if (returnFocus) button.focus();
      },
      lifetime.signal,
    );
    menu.addEventListener(
      'keydown',
      (event) => {
        const index = entries.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === 'Escape') {
          event.preventDefault();
          close?.();
          button.focus();
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const step = event.key === 'ArrowDown' ? 1 : -1;
          entries[(index + step + entries.length) % entries.length]?.focus();
        }
      },
      listen,
    );
    button.setAttribute('aria-expanded', 'true');
    entries[0]?.focus();
  });
}
