/**
 * The canvases pixi draws its text on are drawn in software.
 *
 * pixi renders each text on a 2D canvas (with its shadow or glow, when it has one) and uploads it
 * as a texture. A canvas the browser accelerates draws a large shadow blur on the GPU, and on
 * some GPUs that gives slightly different pixels (a level off in a few of them) each time the
 * same text is drawn anew; an export would then not draw the same video twice. A canvas that
 * says it is read often is drawn by the CPU, which always gives the same pixels.
 */
import { BrowserAdapter, DOMAdapter } from 'pixi.js';
import type { Adapter } from 'pixi.js';

/** `adapter`, but its canvases give 2D contexts that draw in software unless asked otherwise. */
export function softwareCanvasAdapter(adapter: Adapter): Adapter {
  return {
    ...adapter,
    createCanvas(width, height) {
      const canvas = adapter.createCanvas(width, height);
      const getContext = canvas.getContext.bind(canvas) as (
        type: string,
        options?: unknown,
      ) => unknown;
      // The canvas is pixi's own, made for its text: no one else asks it for a context.
      canvas.getContext = ((type: string, options?: Record<string, unknown>) =>
        getContext(
          type,
          type === '2d' ? { willReadFrequently: true, ...options } : options,
        )) as typeof canvas.getContext;
      return canvas;
    },
  };
}

let installed = false;

/** Makes pixi draw its text canvases in software, for every renderer of this page (once). */
export function useSoftwareTextCanvases(): void {
  if (installed) return;
  installed = true;
  DOMAdapter.set(softwareCanvasAdapter(BrowserAdapter));
}
