/** The made-up player's profile picture of the sample cards: drawn, so that no picture is shipped. */

import { Texture } from 'pixi.js';
import { el } from '../dom.ts';
import type { StillPictures } from '../render/pack/still-pack.ts';

function drawAvatar(): HTMLCanvasElement {
  const canvas = el('canvas', { attrs: { width: '256', height: '256' } });
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#2f5d8a';
  context.fillRect(0, 0, 256, 256);
  for (const [x, y, radius, colour] of [
    [168, 88, 40, '#f4d58d'],
    [60, 290, 130, '#3f8f7a'],
    [210, 310, 130, '#24584d'],
  ] as const) {
    context.fillStyle = colour;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }
  return canvas;
}

export function samplePictures(): StillPictures {
  let texture: Texture | null = null;
  return {
    identity: 'sample-avatar',
    of: () => {
      texture ??= Texture.from(drawAvatar(), true);
      return { texture, slice: null };
    },
    release: () => {
      texture?.destroy(true);
      texture = null;
    },
  };
}
