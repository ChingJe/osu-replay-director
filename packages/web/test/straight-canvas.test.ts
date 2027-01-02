import { describe, expect, it } from 'vitest';
import { unpremultiply } from '../src/render/straight-canvas.ts';

/** Every premultiplied colour of alpha `alpha` (a colour is never more than its alpha), one per pixel. */
function premultiplied(alpha: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray((alpha + 1) * 4);
  for (let colour = 0; colour <= alpha; colour++) {
    pixels.set([colour, alpha - colour, colour >> 1, alpha], colour * 4);
  }
  return pixels;
}

describe('unpremultiply', () => {
  it('leaves every opaque and every clear pixel as it is', () => {
    const pixels = new Uint8ClampedArray(256 * 4 * 2);
    for (let value = 0; value < 256; value++) {
      pixels.set([value, 255 - value, value, 255], value * 8);
      pixels.set([value, 255 - value, value, 0], value * 8 + 4);
    }
    const before = pixels.slice();
    unpremultiply(pixels);
    expect(pixels).toEqual(before);
  });

  it('gives half of a white at half its alpha back as white', () => {
    const pixels = new Uint8ClampedArray([128, 128, 128, 128, 64, 32, 0, 128]);
    unpremultiply(pixels);
    expect([...pixels]).toEqual([255, 255, 255, 128, 128, 64, 0, 128]);
  });

  it('gives back colours a canvas premultiplies to the same pixels, at every alpha', () => {
    let largest = 0;
    for (let alpha = 1; alpha < 255; alpha++) {
      const pixels = premultiplied(alpha);
      const before = pixels.slice();
      unpremultiply(pixels);
      for (let at = 0; at < pixels.length; at++) {
        if (at % 4 === 3) continue;
        const again = (pixels[at]! * alpha) / 255;
        largest = Math.max(largest, Math.abs(again - before[at]!));
        expect(Math.round(again), `alpha ${alpha}`).toBe(before[at]);
      }
    }
    // On any ground, a picture's pixel is off the renderer's by at most this share of a step.
    expect(largest).toBeLessThanOrEqual(0.5);
  });

  it('keeps a colour brighter than its alpha at white', () => {
    const pixels = new Uint8ClampedArray([200, 10, 0, 100]);
    unpremultiply(pixels);
    expect([...pixels]).toEqual([255, 26, 0, 100]);
  });
});
