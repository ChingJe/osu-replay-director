/** One picture of the app, as `<Shot>` and the home page draw it. */

import { defineComponent, h, onMounted, onUnmounted, ref } from 'vue';
import type { VNode } from 'vue';
import { withBase } from 'vitepress';
import type { Picture } from '../pictures.ts';

declare const __PICTURES__: Readonly<Record<string, Picture>>;

/** From this width on a picture is too small on the page to read, so a click opens it. */
const OPENS_AT_WIDTH = 800;

export function pictureOf(name: string): Picture | undefined {
  return __PICTURES__[name];
}

// The browser's own lazy loading asks for pictures far below the screen, so a picture gets its
// address only when it is this near; without scripting the copy in `noscript` is shown instead.
const NEAR = '200px';

const escaped = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

const LazyPicture = defineComponent({
  props: {
    name: { type: String, required: true },
    alt: { type: String, required: true },
    deferred: { type: String, default: undefined },
  },
  setup(props) {
    const picture = pictureOf(props.name)!;
    const { width, height } = picture;
    const at = (suffix: string) => withBase(`/screenshots/${props.name}${suffix}`);
    const full = at(picture.webp ? '.webp' : '.png');
    const small = picture.small ? at('-800.webp') : null;
    const set = small === null ? null : `${small} 800w, ${full} ${width}w`;
    const sizes = '(max-width: 900px) 100vw, 900px';
    const placeholder = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'/%3E`;

    const near = ref(false);
    const held = ref<HTMLImageElement>();
    let observer: IntersectionObserver | undefined;
    onMounted(() => {
      observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          near.value = true;
          observer?.disconnect();
        },
        { rootMargin: NEAR },
      );
      if (held.value !== undefined) observer.observe(held.value);
    });
    onUnmounted(() => observer?.disconnect());

    const loaded = () => {
      const image = h('img', {
        ...(set === null ? {} : { srcset: set, sizes }),
        src: full,
        alt: props.alt,
        width,
        height,
        decoding: 'async',
        'data-deferred': props.deferred,
      });
      // A phone takes the small copy whatever the density of its screen.
      return small === null
        ? image
        : h('picture', [
            h('source', { media: '(max-width: 600px)', type: 'image/webp', srcset: small }),
            image,
          ]);
    };
    const without = `<img src="${full}" alt="${escaped(props.alt)}" width="${width}" height="${height}">`;

    return () =>
      near.value
        ? loaded()
        : [
            h('img', {
              ref: held,
              class: 'deferred-picture',
              src: placeholder,
              'data-src': full,
              alt: props.alt,
              width,
              height,
              'data-deferred': props.deferred,
            }),
            h('noscript', { innerHTML: without }),
          ];
  },
});

export function pictureNode(name: string, alt: string, deferred?: 'tab'): VNode | null {
  const picture = pictureOf(name);
  if (picture === undefined) return null;
  const tab = deferred === undefined ? {} : { deferred };
  const node = h(LazyPicture, { key: name, name, alt, ...tab });
  if (picture.width < OPENS_AT_WIDTH) return node;
  return h(
    'a',
    {
      class: 'full-size',
      href: withBase(`/screenshots/${name}${picture.webp ? '.webp' : '.png'}`),
      target: '_blank',
      rel: 'noopener',
      'aria-label': `Open at full size: ${alt}`,
    },
    [node],
  );
}
