/**
 * The beatmap's background as the video draws it: the picture covering the frame, blurred when
 * asked, under a dimming layer. The player's gameplay picture and the scene cards draw it the
 * same way, so it has a view of its own; each lays its frame out and says how blurred and how dark
 * the picture is. The texture is borrowed: whoever loaded it destroys it.
 *
 * Without blur the picture covers the frame exactly. With blur it is enlarged by twice the blur
 * strength on every side, so that the blur never reaches the edge of the picture and the
 * transparent border of the filter is never in view.
 */

import { BlurFilter, Container, Graphics, Sprite } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { coverFit } from './layout.ts';

/** How the background looks in a frame: the sizes are in the frame's units (the stage's pixels). */
export interface BackgroundLook {
  /** Blur strength, in frame units; 0 draws the picture as it is. */
  readonly blur: number;
  /** How dark the picture is under black, 0 (none) to 1. */
  readonly dim: number;
  /** The colour the dimming layer is filled with; black when absent (a solid background uses it). */
  readonly colour?: number;
}

/** The frame a background is laid out in. */
export interface BackgroundFrame {
  readonly width: number;
  readonly height: number;
}

/** The filter's quality: the scene cards' backgrounds were always blurred at this level. */
const BLUR_QUALITY = 4;

export class BackgroundView {
  /** Holds the picture and the dimming; the caller puts it on its stage. */
  readonly display = new Container();
  private readonly texture: Texture | null;
  private readonly picture: Sprite | null;
  private readonly dimming = new Graphics();
  private blur: BlurFilter | null = null;
  private blurred = false;
  private drawnFrame: BackgroundFrame | null = null;
  private drawnColour = Number.NaN;

  /** `texture` is the picture, or null for a background that is only the colour of its dimming layer. */
  constructor(texture: Texture | null) {
    this.texture = texture;
    this.picture = texture ? new Sprite(texture) : null;
    if (this.picture) this.display.addChild(this.picture);
    this.display.addChild(this.dimming);
  }

  /** Lays the background out in `frame` and draws it as `look` says. */
  update(frame: BackgroundFrame, look: BackgroundLook): void {
    const colour = look.colour ?? 0x000000;
    if (
      this.drawnFrame?.width !== frame.width ||
      this.drawnFrame.height !== frame.height ||
      this.drawnColour !== colour
    ) {
      this.dimming.clear().rect(0, 0, frame.width, frame.height).fill(colour);
      this.drawnFrame = { width: frame.width, height: frame.height };
      this.drawnColour = colour;
    }
    this.dimming.alpha = look.dim;
    this.dimming.visible = look.dim > 0;
    if (this.picture && this.texture)
      this.placePicture(this.picture, this.texture, frame, look.blur);
  }

  private placePicture(
    picture: Sprite,
    texture: Texture,
    frame: BackgroundFrame,
    strength: number,
  ): void {
    if (strength <= 0) {
      // Without blur: the picture covers the frame and is centred on it.
      picture.anchor.set(0);
      const cover = coverFit(frame, texture.width, texture.height);
      picture.scale.set(cover.scale);
      picture.position.set(cover.x, cover.y);
      this.setBlur(picture, null);
      return;
    }
    const margin = strength * 2;
    const cover = Math.max(
      (frame.width + margin * 2) / texture.width,
      (frame.height + margin * 2) / texture.height,
    );
    picture.anchor.set(0.5);
    picture.scale.set(cover);
    picture.position.set(frame.width / 2, frame.height / 2);
    this.blur ??= new BlurFilter({ strength, quality: BLUR_QUALITY });
    if (this.blur.strength !== strength) this.blur.strength = strength;
    this.setBlur(picture, this.blur);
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
    this.blur?.destroy();
  }
}
