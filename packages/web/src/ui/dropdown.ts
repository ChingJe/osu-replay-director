/**
 * A menu that drops down from a button (for example a settings menu): the
 * items are buttons; ↑ / ↓ move between them, Enter runs one, and Esc or a
 * click elsewhere closes the menu and returns the focus to the button.
 */

import { el } from '../dom.ts';
import { icon } from './icons.ts';
import type { IconName } from './icons.ts';

export interface DropdownItem {
  label: string;
  icon: IconName;
  /** For tests (`data-item`). */
  name: string;
  run(): void;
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
          class: 'menu__item',
          attrs: { type: 'button', role: 'menuitem', 'data-item': item.name },
        },
        [icon(item.icon), item.label],
      );
      entry.addEventListener('click', () => {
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
    document.addEventListener(
      'pointerdown',
      (event) => {
        const target = event.target as Node;
        if (!menu.contains(target) && !button.contains(target)) close?.();
      },
      { ...listen, capture: true },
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
