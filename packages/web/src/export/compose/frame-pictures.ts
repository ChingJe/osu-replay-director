/**
 * The pictures that fill the frame (the background and the storyboard), or the box their clip
 * gives them: a clip with no box of its own draws as large as the video.
 */

import type { LayoutRect } from '@ord/core';
import type { ClipLayer, Placement } from '@ord/core/edit';
import { Graphics } from 'pixi.js';
import type { Container, Texture } from 'pixi.js';
import { apply, croppedBox, placementMap } from '../../geometry/affine.ts';
import type { Affine } from '../../geometry/affine.ts';
import { boxOfPicture, centreOf } from '../../geometry/layer-place.ts';
import { BackgroundView } from '../../render/background-view.ts';

interface Size {
  readonly width: number;
  readonly height: number;
}

/** Where a picture is drawn: laid out from 0, 0 at `size` (output pixels), cut to `crop`, then moved by `map`. */
export interface PictureArea {
  readonly size: Size;
  readonly map: Affine;
  readonly crop: ReturnType<typeof croppedBox>;
  /** The size of the picture over the size it has as the whole frame. */
  readonly share: number;
}

/** The area of a picture with `placement` in a video of `size`, whose boxes are in `frame`. */
export function pictureArea(
  placement: Readonly<Placement>,
  size: Size,
  frame: Readonly<LayoutRect>,
  perReference: number,
): PictureArea {
  const box = boxOfPicture(placement.rect, frame);
  const about = placementMap(placement, centreOf(box), perReference);
  if (placement.rect === null) {
    const crop = croppedBox(frame, placement.crop, perReference);
    return { size, map: about, crop, share: 1 };
  }
  const [tx, ty] = apply(about, [box.x * perReference, box.y * perReference]);
  const own = { width: box.width * perReference, height: box.height * perReference };
  return {
    size: own,
    map: { ...about, tx, ty },
    crop: croppedBox(
      { x: 0, y: 0, width: box.width, height: box.height },
      placement.crop,
      perReference,
    ) ?? {
      x: 0,
      y: 0,
      ...own,
    },
    share: Math.max(box.width, box.height) / Math.max(frame.width, frame.height),
  };
}

/** What the background clips draw: the beatmap's picture, or their colour when it has none. */
export class BackgroundPictures {
  /** One for the frame and one for the boxes: both may show in every frame, each in its own size. */
  private readonly views = new Map<'frame' | 'box', BackgroundView>();
  private readonly solid = new Graphics();
  private solidColour: string | null = null;
  private readonly size: Size;
  private readonly perReference: number;

  constructor(size: Size, perReference: number) {
    this.size = size;
    this.perReference = perReference;
  }

  /** What `layer` shows in `area`; null for nothing. */
  contentsOf(
    layer: Extract<ClipLayer, { kind: 'background' }>,
    area: PictureArea,
    picture: Texture | null,
  ): Container | null {
    if (picture !== null) {
      const kind = layer.placement.rect === null ? 'frame' : 'box';
      let view = this.views.get(kind);
      if (view === undefined) {
        view = new BackgroundView(picture);
        this.views.set(kind, view);
      }
      const blur = layer.blur * this.perReference * area.share;
      view.update(area.size, { blur, dim: layer.dim });
      return view.display;
    }
    if (layer.colour === null) return null;
    if (this.solidColour !== layer.colour) {
      const { width, height } = this.size;
      this.solid.clear().rect(0, 0, width, height).fill(parseColour(layer.colour, 0x000000));
      this.solidColour = layer.colour;
    }
    return this.solid;
  }

  destroy(): void {
    this.solid.destroy();
    for (const view of this.views.values()) view.destroy();
    this.views.clear();
  }
}

/** `#rrggbb` as a number; the fallback for anything else. */
function parseColour(hex: string, fallback: number): number {
  return /^#[0-9a-f]{6}$/i.test(hex) ? Number.parseInt(hex.slice(1), 16) : fallback;
}
