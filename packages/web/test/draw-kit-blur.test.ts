import { RenderTexture } from 'pixi.js';
import type { BlurFilter, Container, Sprite, WebGLRenderer } from 'pixi.js';
import { expect, it } from 'vitest';
import { DrawKit } from '../src/export/compose/draw-kit.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

useRecordingCanvases();

interface Drawn {
  readonly from: unknown;
  readonly to: unknown;
  readonly clear: boolean;
  readonly blur: { strength: number; padding: number } | null;
}

/** A renderer that keeps what each render reads, writes and blurs. */
function recorder(): { pixi: WebGLRenderer; drawn: Drawn[] } {
  const drawn: Drawn[] = [];
  const render = (options: { container: Container; target: RenderTexture; clear: boolean }) => {
    const sprite = options.container.children[0] as Sprite;
    const [filter] = (sprite.filters ?? []) as readonly BlurFilter[];
    drawn.push({
      from: sprite.texture,
      to: options.target,
      clear: options.clear,
      blur: filter === undefined ? null : { strength: filter.strength, padding: filter.padding },
    });
  };
  return { pixi: { render } as unknown as WebGLRenderer, drawn };
}

it('blurs a copy of the picture back over it, adding nothing around the frame', () => {
  const { pixi, drawn } = recorder();
  const kit = new DrawKit(pixi, { width: 64, height: 36 });
  const target = RenderTexture.create({ width: 64, height: 36 });
  kit.blurBelow(target, 28);
  const copy = kit.texture('below');
  // Transparent room around the picture (a padding) would be blurred into its edges as black.
  expect(drawn).toEqual([
    { from: target, to: copy, clear: true, blur: null },
    { from: copy, to: target, clear: true, blur: { strength: 28, padding: 0 } },
  ]);
});

it('leaves the picture as it is at no strength', () => {
  const { pixi, drawn } = recorder();
  const kit = new DrawKit(pixi, { width: 64, height: 36 });
  kit.blurBelow(RenderTexture.create({ width: 64, height: 36 }), 0);
  expect(drawn).toEqual([]);
});
