/** The video at the top of the home page: one replay, drawn in one layout after another. */

import { defineComponent, h, onMounted, onUnmounted, ref } from 'vue';
import { withBase } from 'vitepress';
import { HERO_SECONDS_PER_LAYOUT, HERO_STARTS_AT } from '../hero.ts';

/** The names of the layouts of the video, in its order; empty when the video was not made. */
declare const __HERO_LAYOUTS__: readonly string[];

/** A little past a cut, so that the frame shown is the new layout's. */
const PAST_THE_CUT_S = 0.02;

const startsAt = (layout: number) => layout * HERO_SECONDS_PER_LAYOUT + PAST_THE_CUT_S;

/** Data saving and slow connections, where the browser tells (Network Information API). */
function connectionIsThrifty(): boolean {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  return connection?.saveData === true || /^(slow-2g|2g|3g)$/.test(connection?.effectiveType ?? '');
}

/**
 * The file is asked for only once the rest of the page has loaded and the video is in view; with
 * less motion or a thrifty connection, only a press of a button asks for it.
 */
export const HeroVideo = defineComponent({
  setup(_, { slots }) {
    const video = ref<HTMLVideoElement>();
    const playing = ref(false);
    const first = Math.max(0, __HERO_LAYOUTS__.indexOf(HERO_STARTS_AT));
    const shown = ref(first);

    let mayStart = false;
    let loaded = false;
    let inView = false;
    let paused = false;
    const stop: (() => void)[] = [];

    const attach = (at: number) => {
      const element = video.value!;
      if (element.getAttribute('src') !== null) return false;
      element.preload = 'auto';
      element.src = withBase('/screenshots/hero.mp4');
      // Set before the metadata is here, this is where playback starts.
      element.currentTime = startsAt(at);
      return true;
    };
    const update = () => {
      const element = video.value;
      if (element === undefined) return;
      if (mayStart && loaded && inView && !paused && !document.hidden) {
        attach(shown.value);
        // A browser may refuse to autoplay; the Play button stays.
        element.play().catch(() => undefined);
      } else {
        element.pause();
      }
    };

    const jumpTo = (layout: number) => {
      shown.value = layout;
      if (!attach(layout)) video.value!.currentTime = startsAt(layout);
    };
    const toggle = () => {
      const element = video.value!;
      paused = !element.paused;
      if (paused) {
        element.pause();
        return;
      }
      mayStart = true;
      attach(shown.value);
      element.play().catch(() => undefined);
    };

    onMounted(() => {
      const element = video.value;
      if (element === undefined) return;
      element.muted = true;
      mayStart =
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches && !connectionIsThrifty();

      const whenLoaded = () => {
        loaded = true;
        update();
      };
      if (document.readyState === 'complete') whenLoaded();
      else {
        window.addEventListener('load', whenLoaded, { once: true });
        stop.push(() => window.removeEventListener('load', whenLoaded));
      }
      const observer = new IntersectionObserver((entries) => {
        inView = entries.at(-1)!.isIntersecting;
        update();
      });
      observer.observe(element);
      stop.push(() => observer.disconnect());
      document.addEventListener('visibilitychange', update);
      stop.push(() => document.removeEventListener('visibilitychange', update));

      // The name follows the frame on screen, which can be behind `currentTime`.
      const follow = (_now: number, frame: VideoFrameCallbackMetadata) => {
        const at = Math.floor(frame.mediaTime / HERO_SECONDS_PER_LAYOUT + 0.01);
        shown.value = Math.min(__HERO_LAYOUTS__.length - 1, at);
        element.requestVideoFrameCallback(follow);
      };
      element.requestVideoFrameCallback?.(follow);
    });
    onUnmounted(() => {
      for (const undo of stop) undo();
    });

    return () => {
      if (__HERO_LAYOUTS__.length === 0) return null;
      return h('div', { class: 'hero-video' }, [
        h('div', { class: 'hero-video__monitor' }, [
          h('video', {
            ref: video,
            muted: true,
            loop: true,
            playsinline: true,
            preload: 'none',
            poster: withBase('/screenshots/hero.webp'),
            width: 1280,
            height: 720,
            'aria-label': 'One replay, drawn in each of the layouts that come with the app',
            onPlay: () => {
              playing.value = true;
            },
            onPause: () => {
              playing.value = false;
            },
          }),
        ]),
        h('div', { class: 'hero-video__under' }, [
          h(
            'div',
            { class: 'hero-video__layouts', role: 'group', 'aria-label': 'Layout in the video' },
            __HERO_LAYOUTS__.map((name, at) =>
              h(
                'button',
                {
                  type: 'button',
                  'aria-current': at === shown.value ? 'true' : undefined,
                  onClick: () => jumpTo(at),
                },
                name,
              ),
            ),
          ),
          h(
            'button',
            { type: 'button', class: 'hero-video__play', onClick: toggle },
            playing.value ? 'Pause' : 'Play',
          ),
        ]),
        h('p', slots.default?.()),
      ]);
    };
  },
});
