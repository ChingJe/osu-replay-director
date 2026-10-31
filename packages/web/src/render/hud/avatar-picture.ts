/**
 * The players' profile pictures in the widgets (the leaderboard's rows, the player info, the map
 * info bar): the picture the widgets' sources hold for a player (`WidgetSources.avatars`), from
 * the window's media, cut to the widget's shape and filling it (the middle of a picture that is
 * not square). While a player has none (no osu! API, no picture, not loaded yet) the widget's
 * stand-in shows instead: the player's initial on a tone of their name.
 *
 * The pictures are held from the first frame that asks for one until the sources change or the
 * widget goes, so that rows changing places do not load them again. An export has loaded every
 * picture its job lists before the first frame, so its frames never draw a stand-in for a
 * picture the job has.
 */

import { Container, Graphics, Sprite } from 'pixi.js';
import type { Texture } from 'pixi.js';
import type { WidgetSources } from '@ord/core';
import type { AssetMedia, Picture } from '../media/asset-media.ts';
import { avatarOf, avatarPictureKey } from '../media/avatars.ts';
import type { HudState } from '../types.ts';
import { elementTime } from './custom-picture.ts';

/** The profile pictures one widget draws, held while the widgets' sources are the same. */
export class AvatarPictures {
  private readonly media: AssetMedia;
  private sources: Readonly<WidgetSources> | null = null;
  /** The pictures used, by hash. */
  private readonly held = new Map<string, Picture>();

  constructor(media: AssetMedia) {
    this.media = media;
  }

  /**
   * What to draw of the picture of `userId` on the frame of `state` at beatmap time `time` (an
   * animation shows the frame of the element's time); null while there is none to draw.
   */
  textureOf(state: Readonly<HudState>, userId: number | null, time: number): Texture | null {
    const sources = state.widgetSources ?? null;
    if (sources !== this.sources) {
      this.release();
      this.sources = sources;
    }
    const sha256 = avatarOf(sources, userId);
    if (sha256 === null) return null;
    let picture = this.held.get(sha256);
    if (picture === undefined) {
      picture = this.media.use(avatarPictureKey(sha256));
      this.held.set(sha256, picture);
    }
    return picture.textureAt(elementTime(state, time));
  }

  /** Lets go of every picture held. */
  release(): void {
    for (const picture of this.held.values()) this.media.release(picture);
    this.held.clear();
  }
}

/** The shape a picture is cut to: a circle, or a square with corners of `radius`. */
export type AvatarShape = 'circle' | { readonly radius: number };

/** A profile picture filling a square of `side` pixels, cut to its shape. */
export class AvatarSprite {
  readonly display = new Container();
  private readonly sprite = new Sprite();
  private readonly side: number;

  constructor(side: number, shape: AvatarShape) {
    this.side = side;
    const mask =
      shape === 'circle'
        ? new Graphics().circle(side / 2, side / 2, side / 2).fill(0xffffff)
        : new Graphics().roundRect(0, 0, side, side, shape.radius).fill(0xffffff);
    this.display.addChild(this.sprite, mask);
    this.sprite.mask = mask;
    this.display.visible = false;
  }

  /** Shows `texture` (nothing for null); returns whether a picture shows. */
  show(texture: Texture | null): boolean {
    this.display.visible = texture !== null && texture.width > 0 && texture.height > 0;
    if (texture === null || !this.display.visible || this.sprite.texture === texture) {
      return this.display.visible;
    }
    this.sprite.texture = texture;
    const scale = this.side / Math.min(texture.width, texture.height);
    this.sprite.scale.set(scale);
    this.sprite.position.set(
      (this.side - texture.width * scale) / 2,
      (this.side - texture.height * scale) / 2,
    );
    return true;
  }
}
