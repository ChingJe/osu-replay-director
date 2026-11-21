/**
 * The page background behind the library and the player's surroundings: the selected
 * beatmap's background image, blurred and dimmed per the theme's `BackdropSettings`, drawn into
 * a downscaled canvas (not `backdrop-filter`) so the cost stays flat at any blur.
 *
 * Two canvases take turns: a new image is painted once into the hidden one, which then fades in
 * over the other (only opacity animates, nothing is repainted per frame). The downscale-then-
 * blur approach and the crossfade timings follow osu!lazer's song select background.
 */

import { fetchCheckedImage } from '../fetch-image.ts';
import type { BackdropSettings } from '../prefs/appearance-prefs.ts';

export interface Backdrop {
  /**
   * Shows another image (an `ord://` URL), crossfading: the old one fades out over 250 ms and
   * the new one in over 500 ms (ease-out). Null fades to the plain theme background. An image
   * that fails to load counts as null. Calls in quick succession only show the last one.
   */
  setImage(url: string | null): void;
  /** Applies other blur and dim values (the theme changed, or the user moved a slider). */
  setSettings(settings: BackdropSettings): void;
  /** Removes the canvas and stops any loading or animation. */
  dispose(): void;
}

/** How long the shown image takes to fade out when another one (or none) replaces it, ms. */
export const FADE_OUT_MS = 250;
/** How long a new image takes to fade in, ms. */
export const FADE_IN_MS = 500;

/** At or below this blur (CSS px) the canvas keeps the full viewport size. */
const FULL_SIZE_BLUR = 4;
/** The downscaled canvas is never narrower than this. */
const MIN_CANVAS_WIDTH = 96;
/** Nor wider than this, even unblurred (a background, not a photo viewer). */
const MAX_CANVAS_WIDTH = 2560;
/** The image is drawn this many blur radii past each edge, so that the edges stay opaque. */
const BLEED_RADII = 3;

/** An image ready to be drawn, with its natural size. */
export interface BackdropImage {
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
}

/** How to paint an image into the backdrop's canvas. */
export interface PaintPlan {
  /** Canvas size in canvas pixels. */
  readonly width: number;
  readonly height: number;
  /** Blur radius to apply while drawing, in canvas pixels (0 = none). */
  readonly blur: number;
  /** Where the image goes (it covers the canvas, centred, plus the bleed). */
  readonly x: number;
  readonly y: number;
  readonly drawWidth: number;
  readonly drawHeight: number;
}

/**
 * The canvas for a `view` (the area the backdrop fills, CSS px) at a blur radius `blur` (CSS
 * px). Above a small radius the canvas shrinks in proportion to the blur, so the radius drawn
 * on it stays about {@link FULL_SIZE_BLUR} canvas pixels: the browser's bilinear upscale to the
 * view does the rest of the blurring, and the cost no longer grows with the radius.
 */
export function paintPlan(
  view: { readonly width: number; readonly height: number },
  image: { readonly width: number; readonly height: number },
  blur: number,
): PaintPlan {
  const viewWidth = Math.max(1, view.width);
  const viewHeight = Math.max(1, view.height);
  const scale = blur <= FULL_SIZE_BLUR ? 1 : FULL_SIZE_BLUR / blur;
  const width = Math.round(
    Math.min(MAX_CANVAS_WIDTH, Math.max(MIN_CANVAS_WIDTH, viewWidth * scale)),
  );
  const height = Math.max(1, Math.round((width * viewHeight) / viewWidth));
  const canvasBlur = (Math.max(0, blur) * width) / viewWidth;
  const bleed = canvasBlur * BLEED_RADII;
  const cover = Math.max(
    (width + 2 * bleed) / Math.max(1, image.width),
    (height + 2 * bleed) / Math.max(1, image.height),
  );
  const drawWidth = image.width * cover;
  const drawHeight = image.height * cover;
  return {
    width,
    height,
    blur: canvasBlur,
    x: (width - drawWidth) / 2,
    y: (height - drawHeight) / 2,
    drawWidth,
    drawHeight,
  };
}

/** One of the two stacked canvases. */
export interface BackdropLayer {
  /** Paints `image` as `plan` says, replacing what was there. */
  paint(image: BackdropImage, plan: PaintPlan): void;
  /**
   * Fades to `opacity` over `duration` ms (0: at once). `onTop` puts this layer above the
   * other one, which a layer fading in needs.
   */
  fade(opacity: 0 | 1, duration: number, onTop: boolean): void;
}

/** Where the backdrop draws; in the page, a few elements in the host (see createBackdrop). */
export interface BackdropSurface {
  readonly layers: readonly [BackdropLayer, BackdropLayer];
  /** The area to fill, in CSS pixels. */
  size(): { width: number; height: number };
  /** Darkens the backdrop by `dim`, 0–1. */
  setDim(dim: number): void;
  /** Calls `listener` whenever the area's size changes; returns the unsubscribe function. */
  onResize(listener: () => void): () => void;
  remove(): void;
}

/** Loads and decodes an image; null when it fails. `signal` aborts it (resolving to null). */
export type ImageLoader = (url: string, signal: AbortSignal) => Promise<BackdropImage | null>;

/** The backdrop's behaviour, on any surface and image loader. */
export function startBackdrop(
  surface: BackdropSurface,
  settings: BackdropSettings,
  load: ImageLoader,
): Backdrop {
  let current = settings;
  /** The URL last asked for. */
  let target: string | null = null;
  /** The URL of the image shown (or fading in), and the image. */
  let shownUrl: string | null = null;
  let shownImage: BackdropImage | null = null;
  /** The layer showing it. */
  let front = 0;
  let loading: AbortController | null = null;
  let disposed = false;

  const plan = (image: BackdropImage): PaintPlan => paintPlan(surface.size(), image, current.blur);

  function show(url: string | null, image: BackdropImage | null): void {
    const old = surface.layers[front]!;
    if (image === null) {
      if (shownImage !== null) old.fade(0, FADE_OUT_MS, false);
      shownUrl = null;
      shownImage = null;
      return;
    }
    const next = surface.layers[1 - front]!;
    next.fade(0, 0, true);
    next.paint(image, plan(image));
    next.fade(1, FADE_IN_MS, true);
    if (shownImage !== null) old.fade(0, FADE_OUT_MS, false);
    front = 1 - front;
    shownUrl = url;
    shownImage = image;
  }

  function repaint(): void {
    if (shownImage !== null) surface.layers[front]!.paint(shownImage, plan(shownImage));
  }

  surface.setDim(current.dim / 100);
  const stopResize = surface.onResize(repaint);

  return {
    setImage(url) {
      if (disposed || url === target) return;
      target = url;
      loading?.abort();
      loading = null;
      if (url === shownUrl) return;
      if (url === null) {
        show(null, null);
        return;
      }
      const request = new AbortController();
      loading = request;
      void load(url, request.signal)
        .catch(() => null)
        .then((image) => {
          if (disposed || request.signal.aborted) return;
          loading = null;
          show(image === null ? null : url, image);
        });
    },
    setSettings(settings) {
      if (disposed) return;
      const blurChanged = settings.blur !== current.blur;
      current = settings;
      surface.setDim(settings.dim / 100);
      if (blurChanged) repaint();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      loading?.abort();
      stopResize();
      surface.remove();
    },
  };
}

/** The fade-in's curve: osu!lazer's OutQuint, approximated. */
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';

function canvasLayer(canvas: HTMLCanvasElement, reducedMotion: () => boolean): BackdropLayer {
  return {
    paint(image, plan) {
      canvas.width = plan.width;
      canvas.height = plan.height;
      const context = canvas.getContext('2d');
      if (!context) return;
      context.filter = plan.blur > 0 ? `blur(${plan.blur.toFixed(2)}px)` : 'none';
      context.drawImage(image.source, plan.x, plan.y, plan.drawWidth, plan.drawHeight);
    },
    fade(opacity, duration, onTop) {
      const time = reducedMotion() ? 0 : duration;
      canvas.style.zIndex = onTop ? '1' : '0';
      if (time === 0) {
        canvas.style.transition = 'none';
      } else {
        // Start from the opacity the canvas has now, then animate.
        canvas.style.transition = 'none';
        canvas.getBoundingClientRect();
        canvas.style.transition = `opacity ${time}ms ${opacity === 1 ? EASE_OUT : 'linear'}`;
      }
      canvas.style.opacity = String(opacity);
    },
  };
}

const loadImageElement: ImageLoader = async (url, signal) => {
  let blob: Blob;
  try {
    // Checked before the browser decodes it: the picture is a file of somebody else's beatmap.
    blob = await fetchCheckedImage(url, signal);
  } catch {
    return null;
  }
  const image = new Image();
  image.decoding = 'async';
  const abort = (): void => image.removeAttribute('src');
  signal.addEventListener('abort', abort, { once: true });
  const objectUrl = URL.createObjectURL(blob);
  image.src = objectUrl;
  try {
    await image.decode();
  } catch {
    return null;
  } finally {
    signal.removeEventListener('abort', abort);
    URL.revokeObjectURL(objectUrl);
  }
  if (signal.aborted || image.naturalWidth === 0) return null;
  return { source: image, width: image.naturalWidth, height: image.naturalHeight };
};

/**
 * Makes `host` a positioned element, so that the backdrop is positioned against it: sets its
 * inline `position` to `relative` when it computes to `static`. Returns the undo, which puts the
 * previous inline value back (unless something else has changed it since).
 */
export function positionHost(host: HTMLElement): () => void {
  const view = host.ownerDocument.defaultView;
  if (view?.getComputedStyle(host).position !== 'static') return () => {};
  const previous = host.style.position;
  host.style.position = 'relative';
  return () => {
    if (host.style.position === 'relative') host.style.position = previous;
  };
}

/** Creates the backdrop as the first child of `host`, which it fills; starts with no image. */
export function createBackdrop(host: HTMLElement, settings: BackdropSettings): Backdrop {
  const document = host.ownerDocument;
  const view = document.defaultView;
  const motion = view?.matchMedia('(prefers-reduced-motion: reduce)');
  const reducedMotion = (): boolean => motion?.matches ?? false;

  const element = document.createElement('div');
  element.className = 'backdrop';
  element.setAttribute('aria-hidden', 'true');
  const canvases = [0, 1].map(() => {
    const canvas = document.createElement('canvas');
    canvas.className = 'backdrop__layer';
    canvas.width = 0;
    canvas.height = 0;
    return canvas;
  });
  const dim = document.createElement('div');
  dim.className = 'backdrop__dim';
  const scrim = document.createElement('div');
  scrim.className = 'backdrop__scrim';
  element.append(...canvases, dim, scrim);
  // The backdrop is positioned against the host and painted under the host's other children.
  const unpositionHost = positionHost(host);
  host.classList.add('has-backdrop');
  host.prepend(element);

  const surface: BackdropSurface = {
    layers: [canvasLayer(canvases[0]!, reducedMotion), canvasLayer(canvases[1]!, reducedMotion)],
    size: () => ({ width: element.clientWidth, height: element.clientHeight }),
    setDim(value) {
      document.documentElement.style.setProperty('--backdrop-dim', String(value));
    },
    onResize(listener) {
      if (!view || !('ResizeObserver' in view)) return () => {};
      let last = '';
      const observer = new view.ResizeObserver(() => {
        const key = `${element.clientWidth}x${element.clientHeight}`;
        if (key === last) return;
        last = key;
        listener();
      });
      observer.observe(element);
      return () => observer.disconnect();
    },
    remove() {
      element.remove();
      host.classList.remove('has-backdrop');
      unpositionHost();
    },
  };
  return startBackdrop(surface, settings, loadImageElement);
}
