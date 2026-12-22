import { el } from '../../dom.ts';
import { libraryPictures } from '../../library/library-pictures.ts';
import { Thumbnails, decodeThumbnail } from '../../library/thumbnails.ts';

/** The width of the widest box a picture has in the list (`projects-tab.css`), CSS pixels. */
const BOX_WIDTH = 72;

/** How far outside the view a picture is already loaded. */
const AHEAD = '200px';

/** The decoded pictures: what the list needs of the shared cache. */
type PictureLoader = Pick<Thumbnails<ImageBitmap>, 'cached' | 'request'>;

function paint(canvas: HTMLCanvasElement, bitmap: ImageBitmap): void {
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  canvas.classList.add('is-in');
}

/** The beatmap backgrounds in the list of projects: each is loaded once its row comes near the view. */
export class ProjectPictures {
  private readonly scroller: HTMLElement;
  private readonly loader: PictureLoader;
  private readonly waiting = new Map<Element, () => void>();
  private observer: IntersectionObserver | null = null;

  constructor(
    scroller: HTMLElement,
    loader: PictureLoader = new Thumbnails<ImageBitmap>({
      cache: libraryPictures.scope(),
      decode: decodeThumbnail,
      release: (bitmap) => bitmap.close(),
    }),
  ) {
    this.scroller = scroller;
    this.loader = loader;
  }

  /** Lets go of the canvases made so far: the list is drawn anew. */
  clear(): void {
    this.observer?.disconnect();
    this.waiting.clear();
  }

  /** A canvas for the picture at `url`; it stays empty when the picture is missing or refused. */
  canvas(url: string): HTMLCanvasElement {
    const canvas = el('canvas');
    const width = Math.ceil(BOX_WIDTH * Math.max(1, window.devicePixelRatio || 1) * 2);
    const ready = this.loader.cached(url, width);
    if (ready !== null) {
      paint(canvas, ready);
      return canvas;
    }
    this.waiting.set(canvas, () => {
      this.loader.request(url, width, 0, new AbortController().signal).then(
        (bitmap) => paint(canvas, bitmap),
        () => canvas.remove(),
      );
    });
    this.observed().observe(canvas);
    return canvas;
  }

  private observed(): IntersectionObserver {
    this.observer ??= new IntersectionObserver(
      (entries, observer) => {
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting) continue;
          observer.unobserve(target);
          this.waiting.get(target)?.();
          this.waiting.delete(target);
        }
      },
      { root: this.scroller, rootMargin: AHEAD },
    );
    return this.observer;
  }
}
