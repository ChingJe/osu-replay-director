// A frame source for tests that read a canvas of any kind through a 2D canvas, as `rgba`
// (the production source reads the renderer's WebGL canvas on the GPU, see `gl-frame-reader.ts`).
import type { FrameSource } from '../packages/web/src/export/frame-source.ts';

/** A source of `rgba` frames read from `canvas` when `start` is called; it reads at once. */
export function canvasFrameSource(canvas: HTMLCanvasElement | OffscreenCanvas): FrameSource {
  const { width, height } = canvas;
  const reader = new OffscreenCanvas(width, height).getContext('2d', {
    willReadFrequently: true,
  });
  if (!reader) throw new Error('A 2D canvas is not available to read the frames.');
  const started: Uint8ClampedArray[] = [];
  return {
    format: 'rgba',
    readAhead: 0,
    start() {
      reader.clearRect(0, 0, width, height);
      reader.drawImage(canvas, 0, 0);
      started.push(reader.getImageData(0, 0, width, height).data);
    },
    async finish(into) {
      const data = started.shift();
      if (!data) throw new Error('No frame was read.');
      into.set(data);
    },
  };
}
