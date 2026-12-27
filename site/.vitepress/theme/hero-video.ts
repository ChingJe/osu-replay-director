/** The video at the top of the home page: one replay, drawn in one layout after another. */

import { defineComponent, h, onMounted, onUnmounted, ref } from 'vue';
import { withBase } from 'vitepress';
import { HERO_FILES, HERO_SECONDS_PER_LAYOUT, HERO_STARTS_AT, SMALL_SCREEN } from '../hero.ts';
import { startsAt } from '../hero.ts';
import { heroPlayback } from '../hero-playback.ts';

/** The names of the layouts of the video, in its order; empty when the video was not made. */
declare const __HERO_LAYOUTS__: readonly string[];

const fileOf = (name: string) => withBase(`/screenshots/${name}`);

/** Data saving and slow connections, where the browser tells (Network Information API). */
function connectionIsThrifty(): boolean {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  return connection?.saveData === true || /^(slow-2g|2g|3g)$/.test(connection?.effectiveType ?? '');
}

export const HeroVideo = defineComponent({
  setup(_, { slots }) {
    const video = ref<HTMLVideoElement>();
    const playing = ref(false);
    const first = Math.max(0, __HERO_LAYOUTS__.indexOf(HERO_STARTS_AT));
    const shown = ref(first);
    /** The still picture covers the video until a frame of it is on screen. */
    const moving = ref(false);
    let asked = first;
    let playback: ReturnType<typeof heroPlayback> | undefined;
    const stop: (() => void)[] = [];

    const jumpTo = (layout: number) => {
      shown.value = layout;
      asked = layout;
      playback?.jumpTo(layout);
    };

    onMounted(() => {
      const element = video.value;
      if (element === undefined) return;
      element.muted = true;
      const player = heroPlayback({
        element,
        source: () =>
          fileOf(
            window.matchMedia(SMALL_SCREEN).matches ? HERO_FILES.smallVideo : HERO_FILES.video,
          ),
        layout: () => shown.value,
        hidden: () => document.hidden,
        mayStart:
          !window.matchMedia('(prefers-reduced-motion: reduce)').matches && !connectionIsThrifty(),
      });
      playback = player;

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

      // The name follows the frame on screen, which can be behind `currentTime`.
      const follow = (_now: number, frame: VideoFrameCallbackMetadata) => {
        // Not before the frame asked for is there, or another layout would flash by.
        moving.value ||= frame.mediaTime >= startsAt(asked) - 0.1;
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
          h('div', { class: 'hero-video__screen' }, [
            h('video', {
              ref: video,
              muted: true,
              loop: true,
              playsinline: true,
              preload: 'none',
              width: 1920,
              height: 1080,
              'aria-label': 'One replay, drawn in each of the layouts that come with the app',
              onPlay: () => {
                playing.value = true;
              },
              onPause: () => {
                playing.value = false;
              },
              // For a browser that does not tell of each frame.
              onPlaying: () => {
                if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) {
                  moving.value = true;
                }
              },
            }),
            h('picture', [
              h('source', { media: SMALL_SCREEN, srcset: fileOf(HERO_FILES.smallStill) }),
              h('img', {
                class: ['hero-video__still', moving.value && 'is-gone'],
                src: fileOf(HERO_FILES.still),
                width: 1920,
                height: 1080,
                // The video under it is named.
                alt: '',
              }),
            ]),
          ]),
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
            { type: 'button', class: 'hero-video__play', onClick: () => playback?.toggle() },
            playing.value ? 'Pause' : 'Play',
          ),
        ]),
        h('p', slots.default?.()),
      ]);
    };
  },
});
