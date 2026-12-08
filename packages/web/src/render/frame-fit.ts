/** How a renderer fits its frame in the page: the container, the device pixel ratio, the layout. */

import { fitFrame } from './layout.ts';
import type { FrameFit, FrameSize, Layout } from './layout.ts';

/** Device pixel ratios above this are not worth their fill-rate cost. */
const MAX_RESOLUTION = 2;

/** Whether two layouts put everything in the same place. */
export function sameLayout(a: Readonly<Layout>, b: Readonly<Layout>): boolean {
  return (Object.keys(a) as (keyof Layout)[]).every((key) => a[key] === b[key]);
}

export function deviceResolution(): number {
  return Math.min(window.devicePixelRatio || 1, MAX_RESOLUTION);
}

/**
 * Where `frame` is shown in `host`: as large as fits, centred by the host's CSS; for a
 * fixed-size renderer, at its own size.
 */
export function hostFit(host: HTMLElement, frame: FrameSize, fixed: boolean): FrameFit {
  if (fixed) return { width: frame.width, height: frame.height, scale: 1 };
  return fitFrame(host.clientWidth, host.clientHeight, frame);
}
