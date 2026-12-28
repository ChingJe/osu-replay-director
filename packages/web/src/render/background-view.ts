/**
 * The beatmap's background: the picture covering the frame, blurred when asked, under a dimming
 * layer over all the picture covers. The texture is borrowed: whoever loaded it destroys it.
 */

import { BlurFilter, Container, Graphics, Sprite } from 'pixi.js';
import type { Texture } from 'pixi.js';
import type { PictureShift } from '@ord/core/edit';
import { coverFit } from './layout.ts';

/** How the background looks in a frame: the sizes are in the frame's units (the stage's pixels). */
export interface BackgroundLook {
  /** Blur strength, in frame units; 0 draws the picture as it is. */
  readonly blur: number;
  /** How dark the picture is under black, 0 (none) to 1. */
  readonly dim: number;
  /** The picture enlarged and moved inside the outline it has without this; absent: still. */
  readonly follow?: PictureShift | undefined;
}

/** The frame a background is laid out in. */
export interface BackgroundFrame {
  readonly width: number;
  readonly height: number;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const sameBox = (a: Box, b: Box): boolean =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** The quality of the blur filter, for the background and for a pack's blurred pictures alike. */
export const BLUR_QUALITY = 4;

export class BackgroundView {
  /** Holds the picture and the dimming; the caller puts it on its stage. */
  readonly display = new Container({ label: 'background' });
  private readonly texture: Texture | null;
  private readonly picture: Sprite | null;
  private readonly dimming = new Graphics();
  /** Masks a picture that follows, or a darkened blurred one, to the box it has when still. */
  private readonly outline = new Graphics();
  private outlined: Box = { width: 0, height: 0, x: 0, y: 0 };
  private blur: BlurFilter | null = null;
  private blurred = false;
  private darkened: Box = { width: 0, height: 0, x: 0, y: 0 };

  /** `texture` is the picture, or null for a background that is only black under its dimming layer. */
  constructor(texture: Texture | null) {
    this.texture = texture;
    this.picture = texture ? new Sprite(texture) : null;
    if (this.picture) this.display.addChild(this.picture);
    this.display.addChild(this.dimming);
  }

  /**
   * Lays the background out in `frame` and draws it as `look` says. `canvasScale`: pixels of the
   * canvas in one of the frame, as a PixiJS blur is not scaled with what it is on.
   */
  update(frame: BackgroundFrame, look: BackgroundLook, canvasScale = 1): void {
    const covered =
      this.picture && this.texture
        ? this.placePicture(this.picture, this.texture, frame, look, canvasScale)
        : { x: 0, y: 0, width: frame.width, height: frame.height };
    this.darken(covered);
    this.dimming.alpha = look.dim;
    this.dimming.visible = look.dim > 0;
  }

  private darken(box: Box): void {
    if (sameBox(box, this.darkened)) return;
    this.darkened = box;
    this.dimming.clear().rect(box.x, box.y, box.width, box.height).fill(0x000000);
  }

  /** Returns the box of the frame's units the picture covers. */
  private placePicture(
    picture: Sprite,
    texture: Texture,
    frame: BackgroundFrame,
    { blur: strength, dim, follow }: BackgroundLook,
    canvasScale: number,
  ): Box {
    if (strength <= 0 && follow === undefined) {
      // Without blur: the picture covers the frame and is centred on it.
      picture.anchor.set(0);
      const cover = coverFit(frame, texture.width, texture.height);
      picture.scale.set(cover.scale);
      picture.position.set(cover.x, cover.y);
      this.keepTo(picture, null);
      this.setBlur(picture, null);
      const { x, y, scale } = cover;
      return { x, y, width: texture.width * scale, height: texture.height * scale };
    }
    const margin = Math.max(0, strength) * 2;
    const cover = Math.max(
      (frame.width + margin * 2) / texture.width,
      (frame.height + margin * 2) / texture.height,
    );
    picture.anchor.set(0.5);
    picture.scale.set(cover * (follow?.zoom ?? 1));
    picture.position.set(
      frame.width * (0.5 + (follow?.x ?? 0)),
      frame.height * (0.5 + (follow?.y ?? 0)),
    );
    const width = texture.width * cover;
    const height = texture.height * cover;
    const box = { width, height, x: (frame.width - width) / 2, y: (frame.height - height) / 2 };
    // The blur fades the picture's edges out past them, where no dimming reaches: a darkened one
    // is cut to the box, and covers exactly what is darkened.
    this.keepTo(picture, follow !== undefined || dim > 0 ? box : null);
    if (strength <= 0) {
      this.setBlur(picture, null);
      return box;
    }
    const onCanvas = strength * canvasScale;
    this.blur ??= new BlurFilter({ strength: onCanvas, quality: BLUR_QUALITY });
    if (this.blur.strength !== onCanvas) this.blur.strength = onCanvas;
    this.setBlur(picture, this.blur);
    return box;
  }

  private keepTo(picture: Sprite, box: Box | null): void {
    const masked = this.outline.parent !== null;
    if (box === null) {
      if (!masked) return;
      picture.mask = null;
      this.display.removeChild(this.outline);
      return;
    }
    const { x, y, width, height } = box;
    if (!sameBox(box, this.outlined)) {
      this.outlined = box;
      this.outline.clear().rect(x, y, width, height).fill(0xffffff);
    }
    if (masked) return;
    this.display.addChild(this.outline);
    picture.mask = this.outline;
  }

  /** Puts the blur filter on the picture, or takes it off (a blur of nothing is no filter). */
  private setBlur(picture: Sprite, filter: BlurFilter | null): void {
    const filtered = filter !== null;
    if (filtered === this.blurred) return;
    picture.filters = filter ? [filter] : null;
    this.blurred = filtered;
  }

  /** Frees the filter (a filter is not a child: it does not go with the display). */
  destroy(): void {
    this.display.destroy({ children: true });
    if (!this.outline.destroyed) this.outline.destroy();
    this.blur?.destroy();
  }
}
