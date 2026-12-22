/**
 * The zoom and pan of the monitor's picture, apart from the page: where the picture is in its
 * area for a zoom and a pan, and what a wheel turn or a menu choice makes of them.
 *
 * A zoom is how many screen pixels a pixel of the video covers: 1 is "100 %" (a pixel of the
 * video for a pixel of the screen), 2 is 200 % (two by two). Fit is no number but the picture as large as
 * its area lets it be, drawn at whatever zoom that is. The pan is how far the picture's centre is
 * from the area's centre, in CSS pixels.
 */

/** The zooms the menu offers besides Fit. */
export const ZOOM_STEPS: readonly number[] = [0.5, 1, 2, 4];

/** The least and the most the picture can be zoomed. */
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 16;

/** The sizes a zoom is worked out from. */
export interface ZoomSizes {
  /** The area the picture is in, CSS px. */
  readonly stage: { readonly width: number; readonly height: number };
  /** The video's size: the pixels of the picture that is exported. */
  readonly video: { readonly width: number; readonly height: number };
  /** Screen pixels per CSS pixel. */
  readonly pixelRatio: number;
}

/** What the monitor shows of the picture: Fit (`zoom` null) or a zoom, and where it is panned to. */
export interface ZoomView {
  readonly zoom: number | null;
  readonly panX: number;
  readonly panY: number;
}

export const FIT_VIEW: ZoomView = { zoom: null, panX: 0, panY: 0 };

/**
 * The width the picture has at Fit, CSS px: as large as fits in the area, in the video's shape,
 * in whole pixels (the canvas is sized so).
 */
export function fitWidth({ stage, video }: ZoomSizes): number {
  if (!(video.width > 0 && video.height > 0)) return 0;
  return Math.floor(Math.min(stage.width, (stage.height * video.width) / video.height));
}

/** The zoom Fit comes to: how many screen pixels a pixel of the video covers when it fits. */
export function fitZoom(sizes: ZoomSizes): number {
  const width = fitWidth(sizes);
  return width > 0 ? (width * sizes.pixelRatio) / sizes.video.width : 1;
}

/** The zoom a view has: its own, or Fit's. */
export function zoomOf(view: ZoomView, sizes: ZoomSizes): number {
  return view.zoom ?? fitZoom(sizes);
}

/** How much larger than at Fit the picture is drawn (1 at Fit). */
export function scaleOf(view: ZoomView, sizes: ZoomSizes): number {
  const fit = fitZoom(sizes);
  return fit > 0 ? zoomOf(view, sizes) / fit : 1;
}

/** The picture's size at `zoom`, CSS px. */
function sizeAt(sizes: ZoomSizes, zoom: number): { width: number; height: number } {
  const width = (sizes.video.width * zoom) / sizes.pixelRatio;
  return { width, height: (width * sizes.video.height) / sizes.video.width };
}

/**
 * `view` with the pan kept where the picture still covers the area: a picture larger than the area
 * cannot be pulled off an edge, a smaller one stays in the middle.
 */
export function clampPan(view: ZoomView, sizes: ZoomSizes): ZoomView {
  if (view.zoom === null) return FIT_VIEW;
  const size = sizeAt(sizes, view.zoom);
  const limit = (picture: number, stage: number): number => Math.max(0, (picture - stage) / 2);
  const x = limit(size.width, sizes.stage.width);
  const y = limit(size.height, sizes.stage.height);
  return {
    zoom: view.zoom,
    panX: Math.min(x, Math.max(-x, view.panX)),
    panY: Math.min(y, Math.max(-y, view.panY)),
  };
}

/** Whether the picture at `view` is larger than the area on some side, so that panning shows another part of it. */
export function canPan(view: ZoomView, sizes: ZoomSizes): boolean {
  if (view.zoom === null) return false;
  const size = sizeAt(sizes, view.zoom);
  return size.width > sizes.stage.width + 0.5 || size.height > sizes.stage.height + 0.5;
}

/**
 * `view` zoomed to `zoom` so that the point of the picture at (`cx`, `cy`), CSS px from the area's
 * centre, stays where it is. The zoom is kept between `MIN_ZOOM` and `MAX_ZOOM`; only the zoom Fit
 * comes to exactly is Fit (a smaller one is a picture smaller than the area).
 */
export function zoomAround(
  view: ZoomView,
  sizes: ZoomSizes,
  zoom: number,
  cx: number,
  cy: number,
): ZoomView {
  const fit = fitZoom(sizes);
  const wanted = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
  if (Math.abs(wanted - fit) <= fit * 1e-9) return FIT_VIEW;
  const was = zoomOf(view, sizes);
  const ratio = wanted / was;
  return clampPan(
    {
      zoom: wanted,
      panX: cx - (cx - view.panX) * ratio,
      panY: cy - (cy - view.panY) * ratio,
    },
    sizes,
  );
}

/** The zoom a turn of the wheel by `deltaY` (positive: away from the user) comes to from `zoom`. */
export function wheelZoom(zoom: number, deltaY: number): number {
  // A notch of a mouse wheel (100) is about 28 %; a trackpad's pinch sends small deltas.
  return zoom * Math.exp(-Math.max(-400, Math.min(400, deltaY)) * 0.0025);
}

/** `view` moved by (`dx`, `dy`) CSS px. */
export function panBy(view: ZoomView, sizes: ZoomSizes, dx: number, dy: number): ZoomView {
  if (view.zoom === null) return view;
  return clampPan({ ...view, panX: view.panX + dx, panY: view.panY + dy }, sizes);
}

/** A zoom as the menu writes it: "137 %" without the space, "50%". */
export function zoomLabel(zoom: number): string {
  const percent = zoom * 100;
  return `${Number.isInteger(percent) ? percent : Math.round(percent * 10) / 10}%`;
}

/** The CSS transform that puts the picture's holder (as large as the area, the picture centred) at `view`. */
export function transformOf(view: ZoomView, sizes: ZoomSizes): string {
  if (view.zoom === null) return '';
  const scale = scaleOf(view, sizes);
  return `translate(${view.panX}px, ${view.panY}px) scale(${scale})`;
}

/**
 * Whether a picture at `zoom` is drawn larger on the screen than the picture the preview draws
 * while it plays (its shorter side at most `quickSide` pixels): each of its pixels then covers more than a
 * screen pixel, and a paused frame, drawn at the video's own size, is sharper than a playing one.
 */
export function exceedsQuickPicture(
  zoom: number,
  video: { readonly width: number; readonly height: number },
  quickSide: number,
): boolean {
  const side = Math.min(video.width, video.height);
  return side * zoom > Math.min(side, quickSide) * (1 + 1e-9);
}
