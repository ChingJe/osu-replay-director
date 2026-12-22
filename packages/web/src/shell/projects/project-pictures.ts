import { el } from '../../dom.ts';
import { libraryPictures } from '../../library/library-pictures.ts';
import { Thumbnails, decodeThumbnail } from '../../library/thumbnails.ts';

/** The width of the widest box a picture has in the list (`projects-tab.css`), CSS pixels. */
const BOX_WIDTH = 72;

/** How far outside the view a picture is already loaded. */
const AHEAD = '200px';

/** Twice the box, so that a picture wider than the box still fills its height. */
const decodeWidth = (): number =>
  Math.ceil(BOX_WIDTH * 2 * Math.max(1, window.devicePixelRatio || 1));

type PictureLoader = Pick<Thumbnails<ImageBitmap>, 'cached' | 'request' | 'forgetFailed' | 'stop'>;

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
  /** The canvases of the list as it is drawn now, with the picture of each. */
  private readonly canvases = new Map<Element, { canvas: HTMLCanvasElement; url: string }>();
  /** The pictures being loaded: the rows of one picture wait for the same request. */
  private readonly loading = new Map<string, Promise<ImageBitmap>>();
  private drawing = new AbortController();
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

  /** Empties the canvases made so far and stops loading for them: the list is drawn anew, or hidden. */
  clear(): void {
    this.drawing.abort();
    this.drawing = new AbortController();
    this.observer?.disconnect();
    for (const { canvas } of this.canvases.values()) canvas.width = 0;
    this.canvases.clear();
    this.loading.clear();
    this.loader.forgetFailed();
  }

  /** {@link clear}, and gives the decoded pictures back. */
  stop(): void {
    this.clear();
    this.loader.stop();
  }

  /** A canvas for the picture at `url`; it is taken out when the picture is missing or refused. */
  canvas(url: string): HTMLCanvasElement {
    const canvas = el('canvas');
    this.canvases.set(canvas, { canvas, url });
    const ready = this.loader.cached(url, decodeWidth());
    if (ready !== null) paint(canvas, ready);
    else this.observed().observe(canvas);
    return canvas;
  }

  private load(canvas: HTMLCanvasElement, url: string): void {
    const { signal } = this.drawing;
    this.request(url, signal).then(
      (bitmap) => {
        if (!signal.aborted) paint(canvas, bitmap);
      },
      () => {
        if (!signal.aborted) canvas.remove();
      },
    );
  }

  private request(url: string, signal: AbortSignal): Promise<ImageBitmap> {
    const loading = this.loading.get(url);
    if (loading !== undefined) return loading;
    const asked = this.loader.request(url, decodeWidth(), 0, signal);
    const ended = (): void => {
      if (this.loading.get(url) === asked) this.loading.delete(url);
    };
    this.loading.set(url, asked);
    asked.then(ended, ended);
    return asked;
  }

  private observed(): IntersectionObserver {
    this.observer ??= new IntersectionObserver(
      (entries, observer) => {
        for (const { isIntersecting, target } of entries) {
          const row = this.canvases.get(target);
          if (!isIntersecting || row === undefined) continue;
          observer.unobserve(target);
          this.load(row.canvas, row.url);
        }
      },
      { root: this.scroller, rootMargin: AHEAD },
    );
    return this.observer;
  }
}
