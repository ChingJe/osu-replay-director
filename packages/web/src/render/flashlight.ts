/**
 * The Flashlight mod's darkness: black over the whole output frame except
 * a soft-edged circle of light (see `playback/flashlight.ts` for where it is and
 * how large), with the lit area darkened further while a slider is
 * followed. It lies above the playfield and the spinners and below the HUD
 * and the cursor.
 *
 * The edge is a smoothstep from the radius (fully lit) to 1.4 times it
 * (fully dark), the shape of osu!lazer's circular flashlight (Copyright (c)
 * ppy Pty Ltd <contact@ppy.sh>, MIT Licence).
 */

import { BufferImageSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { Layout } from './layout.ts';
import { osuToScreenX, osuToScreenY } from './layout.ts';
import type { FlashlightState } from './types.ts';

/** The light fades out from its radius to this many times it. */
export const FLASHLIGHT_SMOOTHNESS = 1.4;

/** Pixels across the texture of the light's edge. */
const EDGE_TEXTURE_SIZE = 256;

/** Hermite smoothstep from 0 at `edge0` to 1 at `edge1`. */
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Opacity of the darkness at `distance` from the light's centre, in units
 * of its radius: none inside the radius, full from `FLASHLIGHT_SMOOTHNESS`
 * radii on.
 */
export function darknessAt(distance: number): number {
  return smoothstep(1, FLASHLIGHT_SMOOTHNESS, distance);
}

/**
 * Black with the darkness as alpha (premultiplied: the colour stays 0) over
 * a square `FLASHLIGHT_SMOOTHNESS` radii from the centre to each side.
 */
function createEdgeTexture(): Texture {
  const size = EDGE_TEXTURE_SIZE;
  const pixels = new Uint8Array(size * size * 4);
  const half = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = (Math.hypot(x + 0.5 - half, y + 0.5 - half) / half) * FLASHLIGHT_SMOOTHNESS;
      pixels[(y * size + x) * 4 + 3] = Math.round(255 * darknessAt(distance));
    }
  }
  return new Texture({
    source: new BufferImageSource({ resource: pixels, width: size, height: size }),
  });
}

export class FlashlightOverlay {
  readonly container = new Container();
  private readonly edgeTexture = createEdgeTexture();
  private readonly edge = new Sprite(this.edgeTexture);
  /** Black around the edge's square. */
  private readonly surround = new Graphics();
  /** The extra darkness while a slider is followed, over everything. */
  private readonly dim = new Graphics();
  private layoutInfo: Layout | null = null;

  constructor() {
    this.edge.anchor.set(0.5);
    this.container.addChild(this.edge, this.surround, this.dim);
    this.container.visible = false;
  }

  /** Call when the layout of the output frame is known or changes. */
  layout(layout: Layout): void {
    this.layoutInfo = layout;
    this.dim.clear().rect(0, 0, layout.width, layout.height).fill(0x000000);
  }

  /** Shows the light as `state` describes; null hides the darkness. */
  update(state: Readonly<FlashlightState> | null): void {
    const layout = this.layoutInfo;
    if (state === null || layout === null) {
      this.container.visible = false;
      return;
    }
    this.container.visible = true;
    const x = osuToScreenX(layout, state.x);
    const y = osuToScreenY(layout, state.y);
    const half = state.radius * FLASHLIGHT_SMOOTHNESS * layout.scale;
    this.edge.position.set(x, y);
    this.edge.width = half * 2;
    this.edge.height = half * 2;

    // Black everywhere outside the edge's square, which may reach past the frame.
    const left = x - half;
    const right = x + half;
    const top = y - half;
    const bottom = y + half;
    const { width, height } = layout;
    const surround = this.surround.clear();
    if (top > 0) surround.rect(0, 0, width, Math.min(height, top));
    if (bottom < height) surround.rect(0, Math.max(0, bottom), width, height - Math.max(0, bottom));
    const bandTop = Math.max(0, top);
    const bandHeight = Math.min(height, bottom) - bandTop;
    if (bandHeight > 0) {
      if (left > 0) surround.rect(0, bandTop, Math.min(width, left), bandHeight);
      if (right < width)
        surround.rect(Math.max(0, right), bandTop, width - Math.max(0, right), bandHeight);
    }
    surround.fill(0x000000);

    this.dim.alpha = state.dim;
    this.dim.visible = state.dim > 0;
  }

  destroy(): void {
    this.container.destroy({ children: true });
    this.edgeTexture.destroy(true);
  }
}
