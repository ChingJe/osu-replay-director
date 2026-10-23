/**
 * Tooltips: the name of a control and its shortcut, shown after the pointer
 * rests on it for 500 ms (at once when moving from one control with a
 * tooltip to another within 300 ms) and while it has keyboard focus. Any
 * element with `data-tip` (and optionally `data-kbd`) gets one; this replaces
 * the native `title`, which cannot be styled. A key the user can rebind is
 * named by its shortcut row instead (`data-tip-shortcut`), and read when the
 * tooltip shows, so it follows the settings.
 */

import { el } from '../dom.ts';
import { shortcutLabel } from '../help/shortcuts.ts';

/** A tooltip's key: as written, or the current key of a shortcut row (by its id). */
export type TipKey = string | { readonly shortcut: string };

/** The attribute that gives a tooltip `key`. */
export function tipKeyAttrs(key: TipKey): Record<string, string> {
  return typeof key === 'string' ? { 'data-kbd': key } : { 'data-tip-shortcut': key.shortcut };
}

const SHOW_DELAY_MS = 500;
const CHAIN_MS = 300;

let installed = false;

export function installTooltips(): void {
  if (installed) return;
  installed = true;
  const tip = el('div', { class: 'tooltip', attrs: { role: 'tooltip' } });
  document.body.append(tip);
  let timer = 0;
  let current: HTMLElement | null = null;
  let hiddenAt = Number.NEGATIVE_INFINITY;

  const show = (target: HTMLElement): void => {
    current = target;
    const text = target.dataset.tip ?? '';
    const { tipShortcut: shortcut } = target.dataset;
    const key = shortcut === undefined ? target.dataset.kbd : shortcutLabel(shortcut);
    tip.replaceChildren(text, ...(key ? [el('span', { class: 'kbd', text: key })] : []));
    // Measured at the top left, where the window's edge does not narrow it.
    tip.style.left = '0px';
    tip.style.top = '0px';
    tip.classList.add('is-open');
    const rect = target.getBoundingClientRect();
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    const left = Math.min(
      window.innerWidth - width - 4,
      Math.max(4, rect.left + rect.width / 2 - width / 2),
    );
    const above = rect.top - height - 6;
    tip.style.left = `${left}px`;
    tip.style.top = `${above >= 4 ? above : rect.bottom + 6}px`;
  };
  const hide = (): void => {
    window.clearTimeout(timer);
    if (current !== null) hiddenAt = performance.now();
    current = null;
    tip.classList.remove('is-open');
  };
  const targetOf = (node: EventTarget | null): HTMLElement | null =>
    node instanceof Element ? node.closest<HTMLElement>('[data-tip]') : null;

  document.addEventListener('pointerover', (event) => {
    const target = targetOf(event.target);
    if (target === current) return;
    hide();
    if (target === null) return;
    const delay = performance.now() - hiddenAt < CHAIN_MS ? 0 : SHOW_DELAY_MS;
    timer = window.setTimeout(() => show(target), delay);
  });
  document.addEventListener('focusin', (event) => {
    const target = targetOf(event.target);
    hide();
    if (target?.matches(':focus-visible')) show(target);
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('scroll', hide, true);
}
