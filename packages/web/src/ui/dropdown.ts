/**
 * A menu that drops down from a button (for example a settings menu): the
 * items are buttons; ↑ / ↓ move between them, Home / End go to the first or
 * last, Enter runs one. Esc, a click elsewhere or leaving the window closes
 * the menu; Esc and leaving the window return the focus to the button.
 */

import { el } from '../dom.ts';
import { closeWhenLeft } from './dismiss.ts';
import { icon } from './icons.ts';
import type { IconName } from './icons.ts';
import { focusItem, overlayHost, placeVertically } from './popup-place.ts';
import { openSelectIn } from './select.ts';

export interface DropdownItem {
  label: string;
  /** The picture before the label; a command that selects (and has no picture of its own) has none. */
  icon: IconName | null;
  /** Drawn before the label in place of an icon: a small view of what the item stands for. */
  picture?: HTMLElement;
  /** Said over the item: what it and the items after it are. */
  heading?: string;
  /** A line is drawn under the item, to set it apart from the commands after it. */
  separated?: boolean;
  /** For tests (`data-item`). */
  name: string;
  /** Runs the item; `event` is the click that chose it (a key press gives a click too). */
  run(event: MouseEvent): void;
  /** Called with true while the pointer or the keyboard is on the item, and false when it leaves it. */
  hover?(over: boolean): void;
  /** Shown but not usable (a feature that comes later); `tip` says why. */
  disabled?: boolean;
  /** A short hint drawn at the item's right edge (a key, "Double-click"). */
  note?: string;
  /** Said in a tip over the item: why it is disabled, what it does. */
  tip?: string;
  /** Destroys something (Delete): drawn in the danger colour. */
  danger?: boolean;
}

/** A menu shown, and how it is closed. */
interface OpenMenu {
  readonly menu: HTMLElement;
  readonly entries: readonly HTMLButtonElement[];
  close(): void;
}

/**
 * Shows a menu of `items` in the body, placed by `place`: the keys move between its items, Esc
 * closes it (and gives the keyboard to `focusBack`), as do a press outside it and `owner`, and
 * leaving the window. `closed` runs once, however it closes.
 */
function showMenu(
  items: readonly DropdownItem[],
  options: {
    place(menu: HTMLElement): void;
    owner?: HTMLElement;
    focusBack?: HTMLElement;
    closed(): void;
  },
): OpenMenu {
  let open = true;
  const lifetime = new AbortController();
  const entries = items.map((item) => {
    const entry = el(
      'button',
      {
        class: item.danger ? 'menu__item menu__item--danger' : 'menu__item',
        attrs: { type: 'button', role: 'menuitem', 'data-item': item.name },
      },
      [
        item.icon === null ? null : icon(item.icon),
        item.picture === undefined
          ? null
          : el('span', { class: 'menu__picture', attrs: { 'aria-hidden': 'true' } }, [
              item.picture,
            ]),
        item.picture === undefined
          ? item.label
          : el('span', { class: 'menu__label', text: item.label }),
        item.note ? el('span', { class: 'shortcut', text: item.note }) : null,
      ],
    );
    if (item.disabled) entry.setAttribute('aria-disabled', 'true');
    if (item.tip !== undefined) entry.dataset.tip = item.tip;
    entry.addEventListener('click', (event) => {
      if (item.disabled) return;
      close();
      item.run(event);
    });
    if (item.hover !== undefined) {
      for (const [type, over] of [
        ['pointerenter', true],
        ['pointerleave', false],
        ['focus', true],
        ['blur', false],
      ] as const) {
        entry.addEventListener(type, () => item.hover!(over));
      }
    }
    return entry;
  });
  const children = items.flatMap((item, at) => [
    ...(item.heading === undefined
      ? []
      : [el('div', { class: 'menu__header', text: item.heading })]),
    entries[at]!,
    ...(item.separated === true ? [el('hr', { class: 'menu__rule' })] : []),
  ]);
  // `tabindex`: a click on a heading keeps the keyboard, and Esc with it, in the menu.
  const menu = el(
    'div',
    { class: 'menu is-open', attrs: { role: 'menu', tabindex: '-1' } },
    children,
  );
  menu.classList.toggle(
    'menu--pictures',
    items.some((item) => item.picture !== undefined),
  );
  const close = (): void => {
    if (!open) return;
    open = false;
    lifetime.abort();
    menu.remove();
    // Whatever the pointer was over lets go (the menu leaves without a pointer event).
    for (const item of items) item.hover?.(false);
    options.closed();
  };
  overlayHost().append(menu);
  options.place(menu);
  const { owner, focusBack } = options;
  closeWhenLeft(
    (target) => menu.contains(target) || owner?.contains(target) === true,
    (cause) => {
      // Leaving the window gives the keyboard back; a press elsewhere moves the focus by itself.
      const returnFocus = cause === 'blur' && menu.contains(document.activeElement);
      close();
      if (returnFocus) focusBack?.focus();
    },
    lifetime.signal,
  );
  menu.addEventListener(
    'keydown',
    (event) => {
      const index = entries.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        focusBack?.focus();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        focusItem(menu, entries[(index + step + entries.length) % entries.length]);
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        focusItem(menu, entries[event.key === 'Home' ? 0 : entries.length - 1]);
      }
    },
    { signal: lifetime.signal },
  );
  focusItem(menu, entries[0]);
  return { menu, entries, close };
}

/**
 * Makes `button` open a menu of `items` (a function: as they are when it opens) below it (above when there is more room there),
 * right-aligned. `key` names what the menu is
 * for (an item's id), so that {@link keepingOpenMenu} can keep it open across a redraw.
 */
export function attachDropdown(
  button: HTMLButtonElement,
  items: readonly DropdownItem[] | (() => readonly DropdownItem[]),
  key?: string,
): void {
  if (key !== undefined) button.dataset.menuKey = key;
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  let shown: OpenMenu | null = null;
  button.addEventListener('click', () => {
    if (shown) {
      shown.close();
      return;
    }
    // The menu lives in the body: it closes when its button is taken off the page (the view
    // re-rendered or went away), or it would stay open with nothing to belong to.
    const removal = new MutationObserver(() => {
      if (!button.isConnected) shown?.close();
    });
    shown = showMenu(typeof items === 'function' ? items() : items, {
      owner: button,
      focusBack: button,
      place: (menu) => {
        const rect = button.getBoundingClientRect();
        placeVertically(menu, rect);
        menu.style.left = `${Math.max(8, rect.right - menu.offsetWidth)}px`;
      },
      closed: () => {
        removal.disconnect();
        button.setAttribute('aria-expanded', 'false');
        shown = null;
      },
    });
    removal.observe(document.body, { childList: true, subtree: true });
    button.setAttribute('aria-expanded', 'true');
  });
}

/**
 * Opens a menu of `items` at the point `x`, `y` (a right-click's, in the window), kept inside
 * the window; the keyboard goes back to `focusBack` when it closes by a key.
 */
export function openContextMenu(
  items: readonly DropdownItem[],
  x: number,
  y: number,
  focusBack?: HTMLElement,
): void {
  showMenu(items, {
    ...(focusBack === undefined ? {} : { focusBack }),
    place: (menu) => {
      menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8))}px`;
      menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8))}px`;
    },
    closed: () => {},
  });
}

/**
 * Runs `redraw`, which rebuilds what `container` holds, keeping a menu that is open from a
 * button in it: the redrawn button with the same key is replaced by the open one, before the
 * menu could notice its button leaving the page. Lists are redrawn whenever values computed in
 * the background arrive, which would otherwise close a menu the user just opened. A menu whose
 * item is gone after the redraw closes. The list of a Select in `container` is kept the same
 * way (see `openSelectIn`).
 */
export function keepingOpenMenu(container: Element, redraw: () => void): void {
  const carry = openSelectIn(container);
  const open = container.querySelector<HTMLElement>('[data-menu-key][aria-expanded="true"]');
  redraw();
  carry?.();
  if (open === null || open.isConnected) return;
  const key = open.dataset.menuKey;
  const successor = [...container.querySelectorAll<HTMLElement>('[data-menu-key]')].find(
    (button) => button.dataset.menuKey === key,
  );
  successor?.replaceWith(open);
}
