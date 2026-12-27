/** One picture of the app, as `<Shot>` and the home page draw it. */

import { h } from 'vue';
import type { VNode } from 'vue';
import { withBase } from 'vitepress';
import type { Picture } from '../pictures.ts';

declare const __PICTURES__: Readonly<Record<string, Picture>>;

/** From this width on a picture is too small on the page to read, so a click opens it. */
const OPENS_AT_WIDTH = 800;

export function pictureOf(name: string): Picture | undefined {
  return __PICTURES__[name];
}

export function pictureNode(name: string, alt: string, deferred?: 'tab'): VNode | null {
  const picture = pictureOf(name);
  if (picture === undefined) return null;
  const { width, height } = picture;
  const at = (suffix: string) => withBase(`/screenshots/${name}${suffix}`);
  const full = at(picture.webp ? '.webp' : '.png');
  const small = picture.small ? at('-800.webp') : null;
  const image = h('img', {
    ...(small === null
      ? {}
      : { srcset: `${small} 800w, ${full} ${width}w`, sizes: '(max-width: 900px) 100vw, 900px' }),
    src: full,
    alt,
    width,
    height,
    loading: 'lazy',
    decoding: 'async',
    'data-deferred': deferred,
  });
  // A phone takes the small copy whatever the density of its screen.
  const node =
    small === null
      ? image
      : h('picture', [
          h('source', { media: '(max-width: 600px)', type: 'image/webp', srcset: small }),
          image,
        ]);
  if (width < OPENS_AT_WIDTH) return node;
  return h(
    'a',
    {
      class: 'full-size',
      href: full,
      target: '_blank',
      rel: 'noopener',
      'aria-label': `Open at full size: ${alt}`,
    },
    [node],
  );
}
