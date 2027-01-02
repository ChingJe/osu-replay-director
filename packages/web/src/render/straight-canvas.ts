// Reading a picture the renderer drew back into a canvas with its colours as a canvas holds them.
import type { Renderer, Texture } from 'pixi.js';

/**
 * Divides the colour of each RGBA pixel by its alpha, in place: the renderer's pixels are
 * premultiplied and a canvas takes straight colours. An opaque or clear pixel is left as it is.
 */
export function unpremultiply(pixels: Uint8ClampedArray): void {
  for (let at = 0; at < pixels.length; at += 4) {
    const alpha = pixels[at + 3]!;
    if (alpha === 0 || alpha === 255) continue;
    for (let channel = at; channel < at + 3; channel++) {
      pixels[channel] = Math.round((pixels[channel]! * 255) / alpha);
    }
  }
}

/**
 * `texture` as `renderer` drew it, in a canvas. Pixi's `extract.canvas` hands the canvas the
 * premultiplied pixels as they are (the step that divides them is switched off in
 * `GlTextureSystem.getPixels`), which darkens every see-through pixel:
 * https://github.com/pixijs/pixijs/blob/v8.24.0/src/rendering/renderers/gl/texture/GlTextureSystem.ts
 */
export function straightCanvas(renderer: Renderer, texture: Texture): HTMLCanvasElement {
  const { pixels, width, height } = renderer.extract.pixels({ target: texture });
  unpremultiply(pixels);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(width, height);
  image.data.set(pixels);
  context.putImageData(image, 0, 0);
  return canvas;
}
