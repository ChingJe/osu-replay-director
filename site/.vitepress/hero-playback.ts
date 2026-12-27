/**
 * When the home video is asked for, played and paused. The file is asked for only once the rest of
 * the page has loaded and the video is in view; with `mayStart` false (less motion, a thrifty
 * connection) only a press of a button asks for it.
 */

import { startsAt } from './hero.ts';

/** The parts of a video element this needs. */
export interface HeroElement {
  readonly paused: boolean;
  preload: string;
  src: string;
  currentTime: number;
  getAttribute(name: string): string | null;
  play(): Promise<unknown>;
  pause(): void;
}

export interface HeroSettings {
  readonly element: HeroElement;
  /** The file for this screen, asked for once: what plays is not changed later. */
  readonly source: () => string;
  /** The layout the video is at. */
  readonly layout: () => number;
  readonly hidden: () => boolean;
  mayStart: boolean;
  /** Where a layout starts in the file, seconds; the home video's cuts when not given. */
  readonly startsAt?: (layout: number) => number;
}

export function heroPlayback(settings: HeroSettings) {
  const { element } = settings;
  const startOf = settings.startsAt ?? startsAt;
  let loaded = false;
  let inView = false;
  /** The reader paused it: it does not start again by itself. */
  let stopped = false;

  const attach = (layout: number) => {
    if (element.getAttribute('src') !== null) return false;
    element.preload = 'auto';
    element.src = settings.source();
    // Set before the metadata is here, this is where playback starts.
    element.currentTime = startOf(layout);
    return true;
  };
  // A browser may refuse to autoplay; the Play button stays.
  const play = () => element.play().catch(() => undefined);
  const update = () => {
    if (settings.mayStart && loaded && inView && !stopped && !settings.hidden()) {
      attach(settings.layout());
      void play();
    } else {
      element.pause();
    }
  };

  return {
    update,
    pageLoaded() {
      loaded = true;
      update();
    },
    seen(visible: boolean) {
      inView = visible;
      update();
    },
    jumpTo(layout: number) {
      if (!attach(layout)) element.currentTime = startOf(layout);
    },
    toggle() {
      stopped = !element.paused;
      if (stopped) {
        element.pause();
        return;
      }
      settings.mayStart = true;
      attach(settings.layout());
      void play();
    },
  };
}
