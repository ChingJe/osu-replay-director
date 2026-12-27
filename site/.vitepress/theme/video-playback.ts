/** A video of the home page on the page: when it loads, and that it plays only while in view. */

import { heroPlayback } from '../hero-playback.ts';
import type { HeroSettings } from '../hero-playback.ts';

/** Data saving and slow connections, where the browser tells (Network Information API). */
function connectionIsThrifty(): boolean {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  return connection?.saveData === true || /^(slow-2g|2g|3g)$/.test(connection?.effectiveType ?? '');
}

type Settings = Pick<HeroSettings, 'source' | 'layout' | 'startsAt'>;

/** Starts the playback of `element`; `stop` undoes what it listens to. */
export function watchPlayback(element: HTMLVideoElement, settings: Settings) {
  element.muted = true;
  const player = heroPlayback({
    ...settings,
    element,
    hidden: () => document.hidden,
    mayStart:
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches && !connectionIsThrifty(),
  });
  const stop: (() => void)[] = [];
  const whenLoaded = () => player.pageLoaded();
  if (document.readyState === 'complete') whenLoaded();
  else {
    window.addEventListener('load', whenLoaded, { once: true });
    stop.push(() => window.removeEventListener('load', whenLoaded));
  }
  const observer = new IntersectionObserver((entries) => {
    player.seen(entries.at(-1)!.isIntersecting);
  });
  observer.observe(element);
  stop.push(() => observer.disconnect());
  document.addEventListener('visibilitychange', player.update);
  stop.push(() => document.removeEventListener('visibilitychange', player.update));
  return {
    player,
    stop: () => {
      for (const undo of stop) undo();
    },
  };
}
