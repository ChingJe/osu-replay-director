/**
 * Toasts: short notices that go away by themselves (4 s, errors 8 s; paused
 * while the pointer is over them). By default they stack at the bottom centre
 * of the window: at most three show, a new one goes below, and the oldest is
 * removed when there are too many. A screen that shows the output frame must
 * not have them cover it, so it gives them a slot in its top bar instead
 * (`setToastSlot`), where one shows at a time and a new one replaces it.
 */

import { el } from '../dom.ts';
import { icon } from './icons.ts';
import type { IconName } from './icons.ts';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

const MAX_TOASTS = 3;
const MAX_TOASTS_IN_SLOT = 1;
const DURATION_MS = 4000;
const ERROR_DURATION_MS = 8000;

const ICONS: Readonly<Record<ToastKind, IconName>> = {
  info: 'info',
  success: 'circle-check',
  warning: 'info',
  error: 'circle-x',
};

let region: HTMLElement | null = null;
let slot: HTMLElement | null = null;

function toastRegion(): HTMLElement {
  if (region === null || !region.isConnected) {
    region = el('div', { class: 'toast-region' });
    document.body.append(region);
  }
  return region;
}

/**
 * Shows toasts in `element` (a place in a top bar) from now on, one at a
 * time; `null` puts them back at the bottom centre. The newest toast already
 * at the bottom moves into the slot and the others go, so none is left
 * covering the screen that asked for the slot.
 */
export function setToastSlot(element: HTMLElement | null): void {
  slot = element;
  if (element === null || region === null) return;
  const newest = region.firstElementChild;
  region.replaceChildren();
  if (newest !== null) element.replaceChildren(newest);
}

/** Where the next toast goes, and how many may show there. */
function toastHost(): { host: HTMLElement; max: number } {
  if (slot?.isConnected) return { host: slot, max: MAX_TOASTS_IN_SLOT };
  return { host: toastRegion(), max: MAX_TOASTS };
}

export function showToast(message: string, kind: ToastKind = 'info'): void {
  const { host, max } = toastHost();
  const close = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: { type: 'button', 'aria-label': 'Dismiss' },
  });
  close.append(icon('x'));
  const toast = el(
    'div',
    {
      class: `toast toast--${kind}`,
      attrs: { role: kind === 'error' ? 'alert' : 'status', 'data-kind': kind },
    },
    [icon(ICONS[kind]), el('span', { class: 'msg', text: message }), close],
  );
  let remaining = kind === 'error' ? ERROR_DURATION_MS : DURATION_MS;
  let startedAt = performance.now();
  let timer = 0;
  const dismiss = (): void => {
    window.clearTimeout(timer);
    toast.classList.add('is-leaving');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
    // Without animations (reduced motion) there is no animationend.
    window.setTimeout(() => toast.remove(), 400);
  };
  const run = (): void => {
    startedAt = performance.now();
    timer = window.setTimeout(dismiss, remaining);
  };
  toast.addEventListener('pointerenter', () => {
    window.clearTimeout(timer);
    remaining -= performance.now() - startedAt;
  });
  toast.addEventListener('pointerleave', run);
  close.addEventListener('click', dismiss);
  // The bottom region stacks its children bottom-up, so the newest goes to
  // the bottom; in a slot the newest is the only one left.
  host.prepend(toast);
  while (host.children.length > max) host.lastElementChild?.remove();
  run();
}
