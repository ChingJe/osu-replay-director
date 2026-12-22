import { el } from '../dom.ts';
import { fetchCheckedImage } from '../fetch-image.ts';

/**
 * An `<img>` that shows the picture at `url` once its size has been checked, with the class
 * `is-in` from then on. One that is missing or refused takes the element out of the page.
 */
export function checkedImage(url: string): HTMLImageElement {
  const image = el('img', { attrs: { alt: '', decoding: 'async' } });
  fetchCheckedImage(url).then(
    (blob) => {
      const objectUrl = URL.createObjectURL(blob);
      const done = (): void => URL.revokeObjectURL(objectUrl);
      image.addEventListener(
        'load',
        () => {
          done();
          image.classList.add('is-in');
        },
        { once: true },
      );
      image.addEventListener(
        'error',
        () => {
          done();
          image.remove();
        },
        { once: true },
      );
      image.src = objectUrl;
    },
    () => image.remove(),
  );
  return image;
}
