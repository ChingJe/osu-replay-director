/** One picture of the app, as `<Shot>` and the home page draw it. */

import { defineComponent, h, onMounted, onUnmounted, ref } from 'vue';
import type { PropType, VNode } from 'vue';
import { withBase } from 'vitepress';
import type { Picture } from '../pictures.ts';
import { OPENS_AT_WIDTH, shownWidth, sizesFor } from '../slots.ts';
import type { Slot } from '../slots.ts';

declare const __PICTURES__: Readonly<Record<string, Picture>>;

export function pictureOf(name: string): Picture | undefined {
  return __PICTURES__[name];
}

const fileOf = (name: string, width: number) => withBase(`/screenshots/${name}-${width}.webp`);

// The browser's own lazy loading asks for pictures far below the screen, so a picture gets its
// address only when it is this near; without scripting the copy in `noscript` is shown instead.
const NEAR = '200px';

const escaped = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

const LazyPicture = defineComponent({
  props: {
    name: { type: String, required: true },
    alt: { type: String, required: true },
    slot: { type: String as PropType<Slot>, required: true },
    /** Behind a tab: asked for only when the tab is chosen. */
    deferred: { type: String, default: undefined },
    /** Stands beside the picture before it, so it starts no further down the page. */
    beside: { type: Boolean, default: false },
  },
  setup(props) {
    const picture = pictureOf(props.name)!;
    const { width, height, widths } = picture;
    const shown = shownWidth(width, props.slot);
    const usual = fileOf(props.name, widths.find((w) => w >= shown) ?? widths.at(-1)!);
    const sources = {
      srcset: widths.map((w) => `${fileOf(props.name, w)} ${w}w`).join(', '),
      sizes: sizesFor(width, props.slot),
    };
    const placeholder = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'/%3E`;

    const near = ref(false);
    const held = ref<HTMLImageElement>();
    let observer: IntersectionObserver | undefined;
    const show = () => {
      near.value = true;
      observer?.disconnect();
    };
    onMounted(() => {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) show();
        },
        { rootMargin: NEAR },
      );
      if (held.value !== undefined) observer.observe(held.value);
      // Printing draws the whole page, and the pictures not scrolled to would be empty.
      window.addEventListener('beforeprint', show);
    });
    onUnmounted(() => {
      observer?.disconnect();
      window.removeEventListener('beforeprint', show);
    });

    const without = `<img src="${usual}" srcset="${sources.srcset}" sizes="${sources.sizes}" alt="${escaped(props.alt)}" width="${width}" height="${height}">`;

    return () =>
      near.value
        ? h('img', {
            ...sources,
            src: usual,
            alt: props.alt,
            width,
            height,
            decoding: 'async',
            'data-deferred': props.deferred,
          })
        : [
            h('img', {
              ref: held,
              class: 'deferred-picture',
              src: placeholder,
              // What the download check reads: the file a desktop screen takes, and its width.
              'data-src': usual,
              'data-shown': shown,
              'data-beside': props.beside ? '1' : undefined,
              alt: props.alt,
              width,
              height,
              'data-deferred': props.deferred,
            }),
            h('noscript', { innerHTML: without }),
          ];
  },
});

export interface PictureOptions {
  readonly slot: Slot;
  readonly deferred?: 'tab';
  readonly beside?: boolean;
}

export function pictureNode(name: string, alt: string, options: PictureOptions): VNode | null {
  const picture = pictureOf(name);
  if (picture === undefined) return null;
  const node = h(LazyPicture, { key: name, name, alt, ...options });
  if (picture.width < OPENS_AT_WIDTH) return node;
  return h(
    'a',
    {
      class: 'full-size',
      href: fileOf(name, picture.widths.at(-1)!),
      target: '_blank',
      rel: 'noopener',
      'aria-label': `Open at full size: ${alt}`,
    },
    [node],
  );
}
