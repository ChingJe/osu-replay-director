/**
 * Tooltips: the name of a control and its shortcut, shown after the pointer
 * rests on it for 500 ms (at once when moving from one control with a
 * tooltip to another within 300 ms) and while it has keyboard focus. Any
 * element with `data-tip` (and optionally `data-kbd`) gets one; this replaces
 * the native `title`, which cannot be styled. A key the user can rebind is
 * named by its shortcut row instead (`data-tip-shortcut`), and read when the
 * tooltip shows, so it follows the settings. A disabled control shows its tip too (the reason it
 * is disabled): one that takes no pointer events is found by where the pointer is.
 */

import { el } from '../dom.ts';
import { shortcutLabel } from '../keys/shortcuts.ts';
import { overlayHost } from './popup-place.ts';

/** A tooltip's key: as written, or the current key of a shortcut row (by its id). */
export type TipKey = string | { readonly shortcut: string };

/** The attribute that gives a tooltip `key`. */
export function tipKeyAttrs(key: TipKey): Record<string, string> {
  return typeof key === 'string' ? { 'data-kbd': key } : { 'data-tip-shortcut': key.shortcut };
}

const SHOW_DELAY_MS = 500;
const CHAIN_MS = 300;

/**
 * Whether `control` can be seen at the point (x, y) of the window: it is not hidden, and no
 * ancestor that clips its content has the point outside. Reads only what is above the control.
 */
function visibleAt(control: HTMLElement, x: number, y: number): boolean {
  if (!control.checkVisibility({ checkVisibilityCSS: true })) return false;
  for (let node = control.parentElement; node !== null; node = node.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(node);
    if (overflowX === 'visible' && overflowY === 'visible') continue;
    const { left, right, top, bottom } = node.getBoundingClientRect();
    if (x < left || x >= right || y < top || y >= bottom) return false;
  }
  return true;
}

const INTERACTIVE = 'button, a, input, select, textarea, [role="button"]';

/** A control that is off: it still shows the tip that says why. */
const DISABLED = ':disabled, .is-disabled, [aria-disabled="true"]';
/** The tipped controls that are off. The stylesheet takes their pointer events away. */
const DISABLED_TIPPED = `[data-tip]:is(${DISABLED})`;

/**
 * The element whose tip is shown for the pointer on `node`: the nearest one with `data-tip`, unless
 * an interactive element without a tip of its own is in between (a Delete button in a row that has
 * a tip does not show the row's). A control that is disabled does not count as one in between:
 * the tip of its row says why it is off.
 */
function tipTarget(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  const tipped = node.closest<HTMLElement>('[data-tip]');
  if (tipped === null) return null;
  const control = node.closest<HTMLElement>(INTERACTIVE);
  const between =
    control !== null &&
    control !== tipped &&
    tipped.contains(control) &&
    !control.matches(DISABLED);
  return between ? null : tipped;
}

let installed = false;

export function installTooltips(): void {
  if (installed) return;
  installed = true;
  const tip = el('div', { class: 'tooltip', attrs: { role: 'tooltip' } });
  document.body.append(tip);
  let timer = 0;
  let current: HTMLElement | null = null;
  let waiting: HTMLElement | null = null;
  let hiddenAt = Number.NEGATIVE_INFINITY;

  const show = (target: HTMLElement): void => {
    waiting = null;
    if (!target.isConnected) return;
    current = target;
    const text = target.dataset.tip ?? '';
    const { tipShortcut: shortcut } = target.dataset;
    const key = shortcut === undefined ? target.dataset.kbd : shortcutLabel(shortcut);
    tip.replaceChildren(text, ...(key ? [el('span', { class: 'kbd', text: key })] : []));
    // Inside the modal dialog on top, if there is one: the rest of the page is under it.
    const host = overlayHost();
    if (tip.parentElement !== host) host.append(tip);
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
    waiting = null;
    if (current !== null) hiddenAt = performance.now();
    current = null;
    tip.classList.remove('is-open');
  };
  const targetOf = tipTarget;
  const schedule = (target: HTMLElement): void => {
    const delay = performance.now() - hiddenAt < CHAIN_MS ? 0 : SHOW_DELAY_MS;
    waiting = target;
    timer = window.setTimeout(() => show(target), delay);
  };
  // The tipped disabled controls inside the element the pointer is over, and the one it is on.
  // Such a control takes no pointer events, so the pointer is over what is behind it.
  let disabled: HTMLElement[] = [];
  let onDisabled: HTMLElement | null = null;

  document.addEventListener('pointerover', (event) => {
    disabled =
      event.target instanceof Element
        ? [...event.target.querySelectorAll<HTMLElement>(DISABLED_TIPPED)]
        : [];
    onDisabled = null;
    const target = targetOf(event.target);
    if (target === (current ?? waiting)) return;
    hide();
    if (target === null) return;
    schedule(target);
  });
  document.addEventListener('pointermove', (event) => {
    if (disabled.length === 0 && onDisabled === null) return;
    const hit =
      disabled.find((control) => {
        if (!control.isConnected) return false;
        const { left, right, top, bottom } = control.getBoundingClientRect();
        return (
          event.clientX >= left &&
          event.clientX < right &&
          event.clientY >= top &&
          event.clientY < bottom &&
          // Only a control that is hit is asked more: one that is hidden or clipped has no tip.
          visibleAt(control, event.clientX, event.clientY)
        );
      }) ?? null;
    if (hit === onDisabled) return;
    onDisabled = hit;
    hide();
    const target = hit ?? targetOf(event.target);
    if (target !== null) schedule(target);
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
