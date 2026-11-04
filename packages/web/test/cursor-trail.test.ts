import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { Cursor } from '../src/render/cursor.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { SkinIni } from '@ord/core';
import type { SkinTextures } from '../src/render/skin-textures.ts';

const textures = {
  image: (name: string) => (name === 'cursortrail' ? Texture.WHITE : null),
} as unknown as SkinTextures;
const ini = {
  general: {
    cursorRotate: false,
    cursorTrailRotate: false,
    cursorExpand: false,
    cursorCentre: true,
  },
} as unknown as SkinIni;
const layout = computeLayout(1280, 720);

/** Drives a cursor along a path, one update per frame (17 ms, so each adds a trail sprite) from frame `from` to `to`. */
function drive(cursor: Cursor, from: number, to: number): void {
  for (let frame = from; frame < to; frame++) {
    cursor.update(
      { x: 100 + frame * 3, y: 80 + Math.sin(frame / 7) * 60, pressed: false },
      layout,
      frame * 17,
    );
  }
}

/** Where the trail's sprites are, in the order they are drawn (the order they overlap in). */
function drawnOrder(cursor: Cursor): string[] {
  const layer = cursor.container.children[0]!;
  return layer.children
    .filter((part) => part.visible)
    .map((part) => `${part.position.x.toFixed(2)},${part.position.y.toFixed(2)}`);
}

describe('the cursor trail', () => {
  it('overlaps its sprites in the same order after a reset as in a cursor made new', () => {
    const fresh = new Cursor(textures, ini);
    const used = new Cursor(textures, ini);
    // The used one has drawn a while (so its ring of sprites is not at the start) and starts over.
    drive(used, 0, 37);
    used.reset();
    drive(fresh, 100, 160);
    drive(used, 100, 160);
    expect(drawnOrder(used)).toEqual(drawnOrder(fresh));
    expect(drawnOrder(fresh).length).toBeGreaterThan(5);
  });
});
