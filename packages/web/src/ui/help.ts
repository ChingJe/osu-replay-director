/**
 * "?" help buttons: a small icon next to a control or heading that opens a
 * popover with two or three sentences on what it is and what it affects.
 * Clicking the button again, Esc or a click elsewhere closes it (Esc returns
 * the focus to the button); only one is open at a time.
 */

import { el } from '../dom.ts';
import { icon } from './icons.ts';

let openPopover: { popover: HTMLElement; button: HTMLButtonElement; close: () => void } | null =
  null;

/** A "?" button that opens a popover with `title` and `text`; `name` is for tests (`data-help`). */
export function helpButton(name: string, title: string, text: string): HTMLButtonElement {
  const button = el('button', {
    class: 'help',
    attrs: {
      type: 'button',
      'aria-label': `About: ${title}`,
      'aria-expanded': 'false',
      'data-help': name,
    },
  });
  button.append(icon('circle-help'));
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    const wasOpen = openPopover?.button === button;
    openPopover?.close();
    if (!wasOpen) open(button, title, text);
  });
  return button;
}

function open(button: HTMLButtonElement, title: string, text: string): void {
  const popover = el('div', { class: 'popover is-open', attrs: { role: 'dialog' } }, [
    el('h4', { text: title }),
    el('p', { text }),
  ]);
  popover.setAttribute('aria-label', title);
  document.body.append(popover);
  const place = (): void => {
    const rect = button.getBoundingClientRect();
    const width = popover.offsetWidth;
    const height = popover.offsetHeight;
    const left = Math.min(
      window.innerWidth - width - 8,
      Math.max(8, rect.left + rect.width / 2 - width / 2),
    );
    const below = rect.bottom + 8;
    popover.style.left = `${left}px`;
    popover.style.top = `${below + height <= window.innerHeight - 8 ? below : rect.top - height - 8}px`;
  };
  place();
  const lifetime = new AbortController();
  const close = (): void => {
    lifetime.abort();
    popover.remove();
    button.setAttribute('aria-expanded', 'false');
    if (openPopover?.popover === popover) openPopover = null;
  };
  const listen = { signal: lifetime.signal };
  document.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target as Node;
      if (!popover.contains(target) && !button.contains(target)) close();
    },
    { ...listen, capture: true },
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
      button.focus();
    },
    listen,
  );
  window.addEventListener('scroll', place, { ...listen, capture: true });
  window.addEventListener('resize', place, listen);
  button.setAttribute('aria-expanded', 'true');
  openPopover = { popover, button, close };
}
