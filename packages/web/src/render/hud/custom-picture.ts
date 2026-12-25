/**
 * The `video.plain` style: a video of the library fitted into its box (whole and centred,
 * `contain`; filling it and cut to it, `cover`; or stretched to it), looping or holding its last
 * frame. It is drawn from the window's asset media (`asset-media.ts`): the video shows the frame
 * of the element's time. (A picture is the `image.plain` style pack, which shares
 * {@link elementTime}.)
 *
 * An element whose file is not chosen yet, or not loaded yet, draws nothing.
 */

import { Graphics, Sprite } from 'pixi.js';
import type { Texture } from 'pixi.js';
import type { HudState } from '../types.ts';
import type { AssetMedia, MediaNeed } from '../media/asset-media.ts';
import { Widget } from './widget.ts';
import type { WidgetColours } from './widget.ts';

/**
 * The time of the element's moving pictures, ms: what its clip gives, or where there is no clip the
 * beatmap time since the playback's start at the play's speed.
 */
export function elementTime(state: Readonly<HudState>, time: number): number {
  if (state.videoTime !== undefined) return state.videoTime;
  const sources = state.widgetSources;
  if (sources == null) return Math.max(0, time);
  const rate = sources.clockRate > 0 ? sources.clockRate : 1;
  return (time - sources.introStart) / rate;
}

export type PictureFit = 'contain' | 'cover' | 'fill';

/** What a fitted element shows: a texture for each element time, and its release when done. */
export interface FittedSource {
  readonly video: Readonly<Pick<MediaNeed, 'file' | 'loop'>>;
  textureAt(time: number, clipId?: string): Texture | null;
  release(): void;
}

/** The video `file` of `media` (none for ''), looping or not. */
export function videoSource(media: AssetMedia, file: string, loop: boolean): FittedSource | null {
  if (file === '') return null;
  const video = media.useVideo(file, loop);
  return {
    video: { file, loop },
    textureAt: (time, clipId) => video.textureAt(time, loop, clipId),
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
  get video(): FittedSource['video'] | null {
    return this.source?.video ?? null;
  }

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
    // A hidden element has no clip: asking the video would move the place another clip has in it.
    if (!this.display.visible) return;
    const texture = this.source?.textureAt(elementTime(state, time), state.clipId) ?? null;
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
    if (this.fit !== 'fill') {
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
