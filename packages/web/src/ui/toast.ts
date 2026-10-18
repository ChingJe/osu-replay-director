/**
 * Toasts: short notices at the bottom centre that go away by themselves (4 s,
 * errors 8 s; paused while the pointer is over them). At most three show; a
 * new one goes below, and the oldest is removed when there are too many.
 */

import { el } from '../dom.ts';
import { icon } from './icons.ts';
import type { IconName } from './icons.ts';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

const MAX_TOASTS = 3;
const DURATION_MS = 4000;
const ERROR_DURATION_MS = 8000;

const ICONS: Readonly<Record<ToastKind, IconName>> = {
  info: 'info',
  success: 'circle-check',
  warning: 'info',
  error: 'circle-x',
};

let region: HTMLElement | null = null;

function toastRegion(): HTMLElement {
  if (region === null || !region.isConnected) {
    region = el('div', { class: 'toast-region' });
    document.body.append(region);
  }
  return region;
}

/** Moves the toasts up, e.g. above a control bar at the bottom; 0 puts them back. */
export function setToastOffset(px: number): void {
  toastRegion().style.bottom = px > 0 ? `${px}px` : '';
}

export function showToast(message: string, kind: ToastKind = 'info'): void {
  const host = toastRegion();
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
  // The region stacks its children bottom-up: the newest goes to the bottom.
  host.prepend(toast);
  while (host.children.length > MAX_TOASTS) host.lastElementChild?.remove();
  run();
}
