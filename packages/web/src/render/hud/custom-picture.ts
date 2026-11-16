/**
 * Pictures and videos the user adds: the `image.plain` style (a picture of the library fitted
 * into its box: whole and centred, `contain`; filling it and cut to it, `cover`; or stretched to
 * it), the `logo.picture` style (the user's own logo, whole and centred) and the `video.plain`
 * style (a video of the library fitted the same ways, looping or holding its last frame). They
 * are drawn from the window's asset media (`asset-media.ts`): an animation or a video shows the
 * frame of the element's time.
 *
 * An element whose file is not chosen yet, or not loaded yet, draws nothing.
 */

import { Graphics, Sprite } from 'pixi.js';
import type { Texture } from 'pixi.js';
import type { HudState } from '../types.ts';
import type { AssetMedia } from '../media/asset-media.ts';
import { Widget } from './widget.ts';
import type { WidgetColours } from './widget.ts';

/**
 * The element's time: video ms since the gameplay began (an export's program time, across cuts),
 * or in the player, where there is no program, the beatmap time since the playback's start at
 * the play's speed. Animations show the frame of this time.
 */
export function elementTime(state: Readonly<HudState>, time: number): number {
  if (state.videoTime !== undefined) return state.videoTime;
  const sources = state.widgetSources;
  if (sources == null) return Math.max(0, time);
  const rate = sources.clockRate > 0 ? sources.clockRate : 1;
  return (time - sources.introStart) / rate;
}

export type PictureFit = 'contain' | 'cover' | 'stretch';

/** What a fitted element shows: a texture for each element time, and its release when done. */
export interface FittedSource {
  textureAt(time: number): Texture | null;
  release(): void;
}

/** The picture `file` of `media` (none for ''). */
export function pictureSource(media: AssetMedia, file: string): FittedSource | null {
  if (file === '') return null;
  const picture = media.use(file);
  return { textureAt: (time) => picture.textureAt(time), release: () => media.release(picture) };
}

/** The video `file` of `media` (none for ''), looping or not. */
export function videoSource(media: AssetMedia, file: string, loop: boolean): FittedSource | null {
  if (file === '') return null;
  const video = media.useVideo(file, loop);
  return {
    textureAt: (time) => video.textureAt(time, loop),
    release: () => media.releaseVideo(video, loop),
  };
}

export class FittedMedia extends Widget {
  private readonly source: FittedSource | null;
  private readonly fit: PictureFit;
  private readonly sprite = new Sprite();
  private readonly mask = new Graphics();
  private width = 0;
  private height = 0;

  /**
   * `dim` (0–1) darkens the picture's own pixels towards black, as a black layer over it alone
   * would: the sprite is tinted, so its opacity, and what shows through it, stay as they are.
   */
  constructor(colours: WidgetColours, source: FittedSource | null, fit: PictureFit, dim = 0) {
    super(colours);
    this.source = source;
    this.fit = fit;
    this.sprite.visible = false;
    const light = Math.round(255 * (1 - Math.min(1, Math.max(0, dim))));
    this.sprite.tint = (light << 16) | (light << 8) | light;
    this.root.addChild(this.sprite);
    if (fit === 'cover') {
      this.root.addChild(this.mask);
      this.sprite.mask = this.mask;
    }
  }

  /** Fits the picture into a box of `width`×`height` reference pixels. */
  resize(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.mask.clear().rect(0, 0, width, height).fill(0xffffff);
    this.place();
  }

  update(state: Readonly<HudState>, time: number): void {
    const texture = this.source?.textureAt(elementTime(state, time)) ?? null;
    if (texture === null) {
      this.sprite.visible = false;
      return;
    }
    if (this.sprite.texture !== texture || !this.sprite.visible) {
      this.sprite.texture = texture;
      this.sprite.visible = true;
      this.place();
    }
  }

  private place(): void {
    const texture: Texture = this.sprite.texture;
    const { width, height } = this;
    if (texture.width <= 0 || texture.height <= 0 || width <= 0 || height <= 0) return;
    let scaleX = width / texture.width;
    let scaleY = height / texture.height;
    if (this.fit !== 'stretch') {
      const scale = this.fit === 'contain' ? Math.min(scaleX, scaleY) : Math.max(scaleX, scaleY);
      scaleX = scale;
      scaleY = scale;
    }
    this.sprite.scale.set(scaleX, scaleY);
    this.sprite.position.set(
      (width - texture.width * scaleX) / 2,
      (height - texture.height * scaleY) / 2,
    );
  }

  override destroy(): void {
    this.source?.release();
    super.destroy();
  }
}
