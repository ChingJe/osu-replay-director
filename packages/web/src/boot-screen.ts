/**
 * The loading page the window starts with (`index.html`: the app icon and one line of text, drawn
 * before this script has run). The line first says the interface is loading; once the script
 * runs it says what it waits for, and when the library has drawn its first frame the loading page
 * fades out and goes. Its look and its half second of silence (no text while the start is quick)
 * are in the page's own style; the fade's length here is the one that style uses, and a test keeps
 * the two the same.
 */

import type { LinkWait } from '@ord/core';

/** How long the loading page takes to fade out, ms (`index.html`: the duration of its animation). */
export const BOOT_FADE_MS = 120;

/** The lines of the loading page. The first is the page's own text before this script runs. */
export const BOOT_STEPS = {
  interface: 'Loading the interface…',
  library: 'Opening the library…',
} as const;

export function libraryStep(wait: LinkWait | null): string {
  if (wait === null) return BOOT_STEPS.library;
  return `Waiting for “${wait.name}” in your library, which leads to ${wait.place}. This takes up to 30 seconds…`;
}

/** The loading page's element and the line of text in it. */
export const BOOT_ID = 'boot';
export const BOOT_STEP_ID = 'boot-step';
/** Added to the loading page when it starts to fade out. */
export const BOOT_LEAVING_CLASS = 'is-leaving';

/** How long past the fade the page is removed when the fade's end is never announced (a window that is not drawn), ms. */
const FADE_SLACK_MS = 100;

/** The part of an element of the loading page that the functions here use. */
export interface BootElement {
  textContent: string | null;
  readonly classList: { add(name: string): void; contains(name: string): boolean };
  remove(): void;
  addEventListener(type: 'animationend', listener: () => void, options: { once: true }): void;
}

/** The part of the page that holds the loading page. */
export interface BootDocument {
  getElementById(id: string): BootElement | null;
}

/** Changes the loading page's line to `step`. Nothing when the loading page is gone. */
export function setBootStep(doc: BootDocument, step: string): void {
  const line = doc.getElementById(BOOT_STEP_ID);
  if (line !== null && line.textContent !== step) line.textContent = step;
}

export interface FinishBootOptions {
  /** The user asked for no motion: the loading page goes at once. */
  reducedMotion: boolean;
  /** Runs `action` after `ms` (`setTimeout`; replaced in tests). */
  later?: (action: () => void, ms: number) => void;
}

/**
 * Fades the loading page out and removes it (at once with reduced motion). Called again while it
 * is fading, or when it is gone, it does nothing.
 */
export function finishBoot(doc: BootDocument, options: FinishBootOptions): void {
  const boot = doc.getElementById(BOOT_ID);
  if (boot === null || boot.classList.contains(BOOT_LEAVING_CLASS)) return;
  if (options.reducedMotion) {
    boot.remove();
    return;
  }
  boot.classList.add(BOOT_LEAVING_CLASS);
  boot.addEventListener('animationend', () => boot.remove(), { once: true });
  // A window that is not drawn runs no animations; the page must go all the same.
  (options.later ?? setTimeout)(() => boot.remove(), BOOT_FADE_MS + FADE_SLACK_MS);
}

/** What `finishBootAfterFirstFrame` asks of the window. */
export interface FrameWindow {
  requestAnimationFrame(callback: () => void): number;
  matchMedia(query: string): { readonly matches: boolean };
}

/**
 * Ends the loading page once the screen that was just mounted has been drawn: the second
 * animation frame comes after the first one's paint.
 */
export function finishBootAfterFirstFrame(doc: BootDocument, win: FrameWindow): void {
  win.requestAnimationFrame(() => {
    win.requestAnimationFrame(() => {
      finishBoot(doc, {
        reducedMotion: win.matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
    });
  });
}
