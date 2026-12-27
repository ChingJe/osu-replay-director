/**
 * The vertical videos of the home page: three layouts side by side on a wide screen, and on a small
 * one a single video that shows them in turn. One `<video>`, fed by the file for the screen.
 */

import { defineComponent, h, onMounted, onUnmounted, ref } from 'vue';
import { withBase } from 'vitepress';
import { SMALL_SCREEN } from '../hero.ts';
import {
  VERTICAL_FILES,
  VERTICAL_LAYOUTS,
  VERTICAL_PICTURE,
  VERTICAL_SECONDS_PER_LAYOUT,
  VERTICAL_WIDE_WIDTH,
  verticalStartsAt,
} from '../vertical.ts';
import { watchPlayback } from './video-playback.ts';

declare const __HAS_VERTICAL__: boolean;

const fileOf = (name: string) => withBase(`/screenshots/${name}`);

/** The still picture is below the first screen: asked for when it is near. */
const NEAR = '200px';
/** The widest the pictures are drawn, CSS pixels: what the download check counts. */
const SHOWN_WIDTH = 800;

const STILL_ATTRIBUTES = `width="${VERTICAL_WIDE_WIDTH}" height="${VERTICAL_PICTURE.height}" alt=""`;
const PLACEHOLDER = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${VERTICAL_WIDE_WIDTH}' height='${VERTICAL_PICTURE.height}'/%3E`;

export const VerticalVideos = defineComponent({
  setup(_, { slots }) {
    const video = ref<HTMLVideoElement>();
    const screen = ref<HTMLElement>();
    const playing = ref(false);
    const shown = ref(0);
    /** The still picture covers the video until a frame of it is on screen. */
    const moving = ref(false);
    const near = ref(false);
    let asked = 0;
    let playback: ReturnType<typeof watchPlayback> | undefined;
    const stop: (() => void)[] = [];

    const jumpTo = (layout: number) => {
      shown.value = layout;
      asked = layout;
      playback?.player.jumpTo(layout);
    };

    onMounted(() => {
      const element = video.value;
      if (element === undefined) return;
      const small = window.matchMedia(SMALL_SCREEN);
      playback = watchPlayback(element, {
        source: () => fileOf(small.matches ? VERTICAL_FILES.smallVideo : VERTICAL_FILES.video),
        layout: () => shown.value,
        // The wide file shows every layout from its start.
        startsAt: (layout) => (small.matches ? verticalStartsAt(layout) : 0),
      });
      stop.push(playback.stop);

      // The two files do not show the same thing: a screen that changes sides takes the other one.
      const changed = () => {
        element.removeAttribute('src');
        element.load();
        moving.value = false;
        shown.value = 0;
        asked = 0;
        playback?.player.update();
      };
      small.addEventListener('change', changed);
      stop.push(() => small.removeEventListener('change', changed));

      const observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          near.value = true;
          observer.disconnect();
        },
        { rootMargin: NEAR },
      );
      observer.observe(screen.value!);
      stop.push(() => observer.disconnect());

      const follow = (_now: number, frame: VideoFrameCallbackMetadata) => {
        const wide = !small.matches;
        moving.value ||= wide || frame.mediaTime >= verticalStartsAt(asked) - 0.1;
        const at = Math.floor(frame.mediaTime / VERTICAL_SECONDS_PER_LAYOUT + 0.01);
        shown.value = wide ? 0 : Math.min(VERTICAL_LAYOUTS.length - 1, at);
        element.requestVideoFrameCallback(follow);
      };
      element.requestVideoFrameCallback?.(follow);
    });
    onUnmounted(() => {
      for (const undo of stop) undo();
    });

    const stillPicture = () => {
      const sources = `<source media="${SMALL_SCREEN}" srcset="${fileOf(VERTICAL_FILES.smallStill)}">`;
      const image = `<img src="${fileOf(VERTICAL_FILES.still)}" ${STILL_ATTRIBUTES}>`;
      if (near.value) {
        return h('picture', [
          h('source', { media: SMALL_SCREEN, srcset: fileOf(VERTICAL_FILES.smallStill) }),
          h('img', {
            class: ['vertical__still', moving.value && 'is-gone'],
            src: fileOf(VERTICAL_FILES.still),
            width: VERTICAL_WIDE_WIDTH,
            height: VERTICAL_PICTURE.height,
            alt: '',
          }),
        ]);
      }
      return [
        h('img', {
          class: 'vertical__still deferred-picture',
          src: PLACEHOLDER,
          'data-src': fileOf(VERTICAL_FILES.still),
          'data-shown': SHOWN_WIDTH,
          width: VERTICAL_WIDE_WIDTH,
          height: VERTICAL_PICTURE.height,
          alt: '',
        }),
        h('noscript', {
          innerHTML: `<picture class="vertical__plain">${sources}${image}</picture>`,
        }),
      ];
    };

    const videoNode = () =>
      h('video', {
        ref: video,
        muted: true,
        loop: true,
        playsinline: true,
        preload: 'none',
        width: VERTICAL_WIDE_WIDTH,
        height: VERTICAL_PICTURE.height,
        'aria-label': `One replay as a vertical video in the layouts ${VERTICAL_LAYOUTS.map(({ name }) => name).join(', ')}`,
        onPlay: () => {
          playing.value = true;
        },
        onPause: () => {
          playing.value = false;
        },
        // For a browser that does not tell of each frame.
        onPlaying: () => {
          if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) moving.value = true;
        },
      });

    return () => {
      if (!__HAS_VERTICAL__) return null;
      return h('div', { class: 'vertical' }, [
        h('div', { class: 'vertical__words' }, [
          h('h2', 'Vertical videos'),
          h('p', slots.default?.()),
        ]),
        h('div', { class: 'vertical__videos' }, [
          h('div', { class: 'vertical__screen', ref: screen }, [
            videoNode(),
            stillPicture(),
            VERTICAL_LAYOUTS.slice(1).map((layout, at) =>
              h('span', { class: 'vertical__gap', key: layout.id, style: gapStyle(at) }),
            ),
          ]),
          h('div', { class: 'vertical__under' }, [
            h(
              'ul',
              { class: 'vertical__names' },
              VERTICAL_LAYOUTS.map(({ id, name }) => h('li', { key: id }, name)),
            ),
            h(
              'div',
              {
                class: 'vertical__layouts',
                role: 'group',
                'aria-label': 'Layout in the vertical video',
              },
              VERTICAL_LAYOUTS.map(({ id, name }, at) =>
                h(
                  'button',
                  {
                    key: id,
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
              {
                type: 'button',
                class: 'vertical__play',
                'aria-label': `${playing.value ? 'Pause' : 'Play'} the vertical videos`,
                onClick: () => playback?.player.toggle(),
              },
              playing.value ? 'Pause' : 'Play',
            ),
          ]),
        ]),
        h('p', { class: 'vertical__more' }, [
          h('a', { href: withBase('/guide/vertical-video') }, 'How to make a vertical video'),
        ]),
      ]);
    };
  },
});

/** Where the gap after picture `at` is in the wide file, a pixel more on each side. */
function gapStyle(at: number) {
  const { width, gap } = VERTICAL_PICTURE;
  const percent = (pixels: number) => `${((pixels / VERTICAL_WIDE_WIDTH) * 100).toFixed(3)}%`;
  return {
    left: `calc(${percent(at * (width + gap) + width)} - 1px)`,
    width: `calc(${percent(gap)} + 2px)`,
  };
}
