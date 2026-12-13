/**
 * Tells the main process the colours of the page under the theme and mode in use (its background
 * and the text on it), so that the next start's window and loading page have them before the
 * settings are read (`window.setBackground`): a light interface starts light from the first frame.
 */
import { isWindowBackground } from '@ord/core';
import type { WindowLook } from '@ord/core';
import { call } from './ipc.ts';

/** The part of the page's root that holds the colours. */
export interface BackgroundRoot {
  /**
   * The colour of the token `name` (a custom property of the root) as the page shows it in the
   * colour scheme `scheme`, `#rrggbb`; anything else when it is not an opaque colour.
   */
  property(name: string, scheme: Scheme): string;
}

/** The request of `window.setBackground`. */
export type WindowBackgroundRequest = WindowLook & {
  system?: { dark: WindowLook; light: WindowLook };
};

/** A colour scheme of the page. */
export type Scheme = 'dark' | 'light';

/** The token of the page's background, and the one of the quiet text the loading page uses. */
const BACKGROUND_TOKEN = '--color-bg';
const TEXT_TOKEN = '--color-text-3';

let sent: string | null = null;

/** What the page keeps of a look: its background and, in the light scheme only, its text colour. */
function lookIn(root: BackgroundRoot, scheme: Scheme): WindowLook | null {
  const color = root.property(BACKGROUND_TOKEN, scheme).trim().toLowerCase();
  if (!isWindowBackground(color)) return null;
  // The loading page keeps its own grey on a dark page, in every theme: only a light page has another.
  if (scheme === 'dark') return { color };
  const quiet = root.property(TEXT_TOKEN, scheme).trim().toLowerCase();
  return isWindowBackground(quiet) ? { color, text: quiet } : { color };
}

/**
 * Sends the colours of the page's look (`--color-bg`, and `--color-text-3` in the light scheme)
 * when they differ from the ones sent last (the first time, every start; then each change of
 * theme or mode). Under the System mode (`system`) both looks are sent as well, because the
 * next start shows the one of the system's setting then. A background that is not `#rrggbb` is
 * not sent; a text colour that is not is left out. A failure to send is ignored: the next start
 * then opens with the colours it had.
 */
export function reportBackground(
  root: BackgroundRoot,
  shown: Scheme,
  system: boolean,
  send: (request: WindowBackgroundRequest) => Promise<unknown> = (request) =>
    call('window.setBackground', request),
): void {
  const look = lookIn(root, shown);
  if (look === null) return;
  const dark = lookIn(root, 'dark');
  const light = lookIn(root, 'light');
  const request: WindowBackgroundRequest =
    system && dark !== null && light !== null ? { ...look, system: { dark, light } } : look;
  const key = JSON.stringify(request);
  if (key === sent) return;
  const previous = sent;
  sent = key;
  send(request).catch(() => {
    sent = previous;
  });
}

/** `#rrggbb` for the computed `color` of an element (`rgb(r, g, b)`); the text itself for anything else. */
export function toHex(computed: string): string {
  const match = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/.exec(computed.trim());
  if (!match) return computed;
  return `#${[match[1], match[2], match[3]]
    .map((channel) => Number(channel).toString(16).padStart(2, '0'))
    .join('')}`;
}

/**
 * `root` (the page's `<html>` element) as a {@link BackgroundRoot}. A token is read through an
 * element that uses it as its colour: the token's value may be written for both modes
 * (`light-dark()`), which the browser resolves only where a property uses it.
 */
export function pageBackgroundRoot(root: HTMLElement): BackgroundRoot {
  return {
    property(name, scheme) {
      const probe = root.ownerDocument.createElement('span');
      probe.hidden = true;
      probe.style.colorScheme = scheme;
      probe.style.color = `var(${name})`;
      root.append(probe);
      const computed = getComputedStyle(probe).color;
      probe.remove();
      return toHex(computed);
    },
  };
}
