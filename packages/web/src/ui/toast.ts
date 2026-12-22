/**
 * Toasts: short notices that go away by themselves (4 s, errors 8 s; paused
 * while the pointer is over them). By default they stack at the bottom centre
 * of the window: at most three show, a new one goes below, and the oldest is
 * removed when there are too many. A screen that shows the output frame must
 * not have them cover it, so it gives them a slot in its top bar instead
 * (`setToastSlot`), where one shows at a time and a new one replaces it.
 * While a modal dialog is open they are all inside it, at the top edge of the window, away from
 * the dialog's buttons.
 */

import { el } from '../dom.ts';
import type { ToastKind } from '../messages.ts';
import { logToApp } from '../page-log.ts';
import { icon } from './icons.ts';
import type { IconName } from './icons.ts';
import { overlayHost } from './popup-place.ts';
import { ToastPlacement, titleIfTruncated } from './toast-placement.ts';

/** A button of a toast: it runs `run` and dismisses the toast, unless that returns false. */
interface ToastAction {
  readonly label: string;
  run(): unknown;
}

/** What more a toast offers: a button (Undo) or several, and how long it stays. */
export interface ToastOptions {
  readonly action?: ToastAction;
  /** Several buttons, in the order shown (instead of `action`). */
  readonly actions?: readonly ToastAction[];
  /** Replaces the usual time on screen, ms. */
  readonly durationMs?: number;
  /** Shows it at the bottom of the page, where a long message wraps, though a top bar has a slot. */
  readonly inPage?: boolean;
  /** Its time runs only while the application is in front. */
  readonly onlyInFront?: boolean;
}

/** A toast shown: `dismiss` takes it away at once (what it offered is over). */
export interface ToastHandle {
  dismiss(): void;
  /** Takes it away without its fading, for another that is shown in its place. */
  remove(): void;
}

const DURATION_MS = 4000;
/** How long a toast that offers Undo stays: long enough to read it and decide, ms. */
export const UNDO_OFFER_MS = 6000;
const ERROR_DURATION_MS = 8000;

const ICONS: Readonly<Record<ToastKind, IconName>> = {
  info: 'info',
  success: 'circle-check',
  warning: 'info',
  error: 'circle-x',
};

let region: HTMLElement | null = null;
/** The dialog on top, or the body, when it was last looked for. */
let host: HTMLElement | null = null;
const placement = new ToastPlacement<Element>(() => {
  region = el('div', { class: 'toast-region' });
  (host ?? document.body).append(region);
  return region;
});

/** Takes the toasts to where they can be pressed; to be called when a dialog opened or closed. */
export function followDialogs(): void {
  const next = overlayHost();
  if (next === host) return;
  host = next;
  if (region?.isConnected === true) host.append(region);
  placement.setCovered(host !== document.body);
  for (const toast of document.querySelectorAll('.toast')) {
    toast.classList.add('is-moved');
    // The browser tells of no pointer leaving an element that was moved away from under it.
    toast.dispatchEvent(new Event('pointerleave'));
  }
}

/**
 * Shows toasts in `element` (a place in a top bar) from now on, one at a
 * time; `null` puts them back at the bottom centre (see `ToastPlacement`).
 */
export function setToastSlot(element: HTMLElement | null): void {
  placement.setSlot(element);
}

export function showToast(
  message: string,
  kind: ToastKind = 'info',
  options: ToastOptions = {},
): ToastHandle {
  // What the user is told of a failure is kept in the log too.
  if (kind === 'error' || kind === 'warning')
    logToApp(kind === 'error' ? 'error' : 'warn', message);
  const text = el('span', { class: 'msg', text: message });
  const close = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: { type: 'button', 'aria-label': 'Dismiss' },
  });
  close.append(icon('x'));
  const offered = options.actions ?? (options.action === undefined ? [] : [options.action]);
  const buttons = offered.map((action) => {
    const button = el('button', {
      class: 'btn btn--sm btn--ghost act',
      text: action.label,
      attrs: { type: 'button', 'data-toast-action': action.label.toLowerCase() },
    });
    button.addEventListener('click', () => {
      if (action.run() !== false) dismiss();
    });
    return button;
  });
  const toast = el(
    'div',
    {
      class: `toast toast--${kind}`,
      attrs: { role: kind === 'error' ? 'alert' : 'status', 'data-kind': kind },
    },
    [icon(ICONS[kind]), text, ...buttons, close],
  );
  let remaining = options.durationMs ?? (kind === 'error' ? ERROR_DURATION_MS : DURATION_MS);
  let startedAt = 0;
  let timer = 0;
  const lifetime = new AbortController();
  const stop = (): void => {
    if (timer === 0) return;
    window.clearTimeout(timer);
    timer = 0;
    remaining -= performance.now() - startedAt;
  };
  const remove = (): void => {
    stop();
    lifetime.abort();
    toast.remove();
  };
  const dismiss = (): void => {
    stop();
    lifetime.abort();
    toast.classList.add('is-leaving');
    placement.leaves(toast);
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
    // Without animations (reduced motion) there is no animationend.
    window.setTimeout(() => toast.remove(), 400);
  };
  let pointed = false;
  const run = (): void => {
    stop();
    if (lifetime.signal.aborted || pointed) return;
    if (options.onlyInFront === true && !document.hasFocus()) return;
    startedAt = performance.now();
    timer = window.setTimeout(dismiss, remaining);
  };
  toast.addEventListener('pointerenter', () => {
    // Measured now: whether the message fits depends on where it is shown.
    titleIfTruncated(text);
    pointed = true;
    stop();
  });
  toast.addEventListener('pointerleave', () => {
    pointed = false;
    run();
  });
  if (options.onlyInFront === true) {
    window.addEventListener('focus', run, { signal: lifetime.signal });
    window.addEventListener('blur', stop, { signal: lifetime.signal });
  }
  close.addEventListener('click', dismiss);
  followDialogs();
  placement.add(toast, options.inPage === true);
  run();
  return { dismiss, remove };
}
