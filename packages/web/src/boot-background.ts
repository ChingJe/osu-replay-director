/**
 * Tells the main process the colour of the page's background under the theme in use, so that the
 * next start's window and loading page have it before the settings are read (`window.setBackground`).
 */
import { isWindowBackground } from '@ord/core';
import { call } from './ipc.ts';

/** The part of the page's root that holds the colour. */
export interface BackgroundRoot {
  /** The value of the custom property `name` on the root, as written in the stylesheet (may have spaces around it). */
  property(name: string): string;
}

let sent: string | null = null;

/**
 * Sends the colour of `--color-bg` when it differs from the one sent last (the first time, every
 * start; then each theme change). A colour that is not `#rrggbb` is not sent, and a failure to
 * send is ignored: the next start then opens with the colour it had.
 */
export function reportBackground(
  root: BackgroundRoot,
  send: (color: string) => Promise<unknown> = (color) => call('window.setBackground', { color }),
): void {
  const color = root.property('--color-bg').trim();
  if (!isWindowBackground(color) || color.toLowerCase() === sent) return;
  const previous = sent;
  sent = color.toLowerCase();
  send(color).catch(() => {
    sent = previous;
  });
}

/** `root` as a {@link BackgroundRoot}: the page's `<html>` element. */
export function pageBackgroundRoot(root: HTMLElement): BackgroundRoot {
  return { property: (name) => getComputedStyle(root).getPropertyValue(name) };
}
