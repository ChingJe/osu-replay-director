/**
 * Tells the main process the colours of the page under the theme and mode in use (its background
 * and the text on it), so that the next start's window and loading page have them before the
 * settings are read (`window.setBackground`): a light interface starts light from the first frame.
 */
import { isWindowBackground } from '@ord/core';
import { call } from './ipc.ts';

/** The part of the page's root that holds the colours. */
export interface BackgroundRoot {
  /**
   * The colour of the token `name` (a custom property of the root) as the page shows it now,
   * `#rrggbb`; anything else when it is not an opaque colour.
   */
  property(name: string): string;
}

/** The token of the page's background, and the one of the quiet text the loading page uses. */
const BACKGROUND_TOKEN = '--color-bg';
const TEXT_TOKEN = '--color-text-3';

let sent: string | null = null;

/**
 * Sends the colours of `--color-bg` and `--color-text-3` when they differ from the ones sent last
 * (the first time, every start; then each change of theme or mode). A background that is not
 * `#rrggbb` is not sent; a text colour that is not is left out. A failure to send is ignored: the
 * next start then opens with the colours it had.
 */
export function reportBackground(
  root: BackgroundRoot,
  send: (color: string, text?: string) => Promise<unknown> = (color, text) =>
    call('window.setBackground', text === undefined ? { color } : { color, text }),
): void {
  const color = root.property(BACKGROUND_TOKEN).trim().toLowerCase();
  if (!isWindowBackground(color)) return;
  const quiet = root.property(TEXT_TOKEN).trim().toLowerCase();
  const text = isWindowBackground(quiet) ? quiet : undefined;
  const key = `${color}|${text ?? ''}`;
  if (key === sent) return;
  const previous = sent;
  sent = key;
  send(color, text).catch(() => {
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
    property(name) {
      const probe = root.ownerDocument.createElement('span');
      probe.hidden = true;
      probe.style.color = `var(${name})`;
      root.append(probe);
      const computed = getComputedStyle(probe).color;
      probe.remove();
      return toHex(computed);
    },
  };
}
