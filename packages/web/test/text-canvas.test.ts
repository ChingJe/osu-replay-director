// The adapter that makes pixi's text canvases draw in software: the 2D contexts it gives ask for
// it, and the other kinds of contexts and the options a caller passes are left as they are.
import { describe, expect, it } from 'vitest';
import type { Adapter } from 'pixi.js';
import { softwareCanvasAdapter } from '../src/render/text-canvas.ts';

function fakeAdapter(asked: { type: string; options: unknown }[]): Adapter {
  return {
    createCanvas: (width: number, height: number) =>
      ({
        width,
        height,
        getContext(type: string, options?: unknown) {
          asked.push({ type, options });
          return {};
        },
      }) as unknown as HTMLCanvasElement,
  } as unknown as Adapter;
}

describe('the canvases of pixi’s text', () => {
  it('give 2D contexts that are drawn by the CPU', () => {
    const asked: { type: string; options: unknown }[] = [];
    const canvas = softwareCanvasAdapter(fakeAdapter(asked)).createCanvas(64, 32);
    expect([canvas.width, canvas.height]).toEqual([64, 32]);
    canvas.getContext('2d');
    expect(asked).toEqual([{ type: '2d', options: { willReadFrequently: true } }]);
  });

  it('keep the options a caller passes, and what is not a 2D context', () => {
    const asked: { type: string; options: unknown }[] = [];
    const canvas = softwareCanvasAdapter(fakeAdapter(asked)).createCanvas(8, 8);
    canvas.getContext('2d', { alpha: false, willReadFrequently: false });
    canvas.getContext('webgl2', { antialias: true });
    expect(asked).toEqual([
      { type: '2d', options: { willReadFrequently: false, alpha: false } },
      { type: 'webgl2', options: { antialias: true } },
    ]);
  });

  it('keep the rest of the adapter', () => {
    const base = { ...fakeAdapter([]), marker: 1 } as unknown as Adapter;
    expect((softwareCanvasAdapter(base) as unknown as { marker: number }).marker).toBe(1);
  });
});
