/**
 * The song progress pie, left of the accuracy: a pie that fills through the
 * play (and empties through the intro), a white border and a centre dot.
 *
 * Built in, after osu!lazer's `LegacySongProgress` and its placement in
 * `LegacySkin` (Copyright (c) ppy Pty Ltd, MIT Licence; see
 * THIRD_PARTY_NOTICES.md).
 */

import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';
import { clamp01 } from '../anim/easing.ts';
import { formatSkinAccuracy } from '../font-layout.ts';
import type { GlyphMap } from '../skin-textures.ts';
import { SpriteText } from '../sprite-text.ts';
import type { HudState, SongProgressState } from '../types.ts';
import { skinFrameSize } from './element.ts';
import type { FrameLayout, HudElement, HudSkin, SkinBox } from './element.ts';
import type { Layout } from '../layout.ts';
import { disk, rasterize, ring, sector, union } from './progress-raster.ts';
import { ACCURACY_SCALE, accuracyTop, shownScore } from './score-layout.ts';

/**
 * The pie: its right edge is this far left of the accuracy's width from the
 * right edge (in the parent's space, so not scaled; lazer's `LegacySkin`).
 */
const PIE_GAP = 18;
const PIE_DIAMETER = 33;
const PIE_BORDER = 2;
/** Diameter of the progress inside the border, relative to the pie's. */
const PIE_FILL = 0.92;
const PIE_DOT = 4;
export const PIE_INTRO_COLOUR = { color: 0xc7ff2f, alpha: 153 / 255 } as const;
export const PIE_PLAY_COLOUR = { color: 0xffffff, alpha: 153 / 255 } as const;
/**
 * Texels of the pie's textures per output pixel: twice, so that the smooth edge of the pixels
 * (see `progress-raster.ts`) is averaged by the GPU's bilinear minification, not sampled at a
 * point. The texture's pixels are the same on every machine; the minified result is the GPU's.
 */
const TEXELS_PER_PIXEL = 2;
/** Texels added around the pie's textures, so that the ramp of its edge is not cut. */
const TEXTURE_MARGIN = 2;
/** Progress steps the pie is redrawn at (a full turn). */
const PIE_STEPS = 2000;
/** The accuracy text the pie is placed by (lazer places it once, by the starting 100.00%). */
const PIE_REFERENCE_ACCURACY = 1;

/**
 * The filled part of the pie, as clockwise angles in radians from 12 o'clock:
 * in the play it grows clockwise from the top; in the intro the part left
 * (`1 - progress`) is drawn mirrored, so it empties clockwise from the top
 * (stable's counter-clockwise intro pie). Null when nothing is filled.
 */
export function pieSector(
  progress: number,
  intro: boolean,
): { readonly start: number; readonly end: number } | null {
  const p = clamp01(progress);
  const turn = 2 * Math.PI;
  if (intro) return p >= 1 ? null : { start: p * turn, end: turn };
  return p <= 0 ? null : { start: 0, end: p * turn };
}

/** A premultiplied RGBA texture of `pixels`, `side` texels across. */
function textureOf(pixels: Uint8Array, side: number): Texture {
  return new Texture({
    source: new BufferImageSource({
      resource: pixels,
      width: side,
      height: side,
      alphaMode: 'premultiplied-alpha',
    }),
  });
}

/** Puts `texture` on `sprite`, destroying the one it had (the shared empty one stays). */
function replaceTexture(sprite: Sprite, texture: Texture): void {
  const old = sprite.texture;
  sprite.texture = texture;
  if (old !== Texture.EMPTY) old.destroy(true);
}

export class SongProgressPie implements HudElement {
  /** The pie's border and centre dot, in front of the health bar (as in stable). */
  readonly display = new Container();
  /**
   * The pie's progress fill, behind the health bar (as in stable); the HUD
   * puts it below the health bar. Placed like `display`.
   */
  readonly underlay = new Container();
  private readonly frame = new Sprite();
  private readonly fill = new Sprite();
  /** The fill's pixels and the source of its texture; null until the layout gives the scale. */
  private fillPixels: { readonly pixels: Uint8Array; readonly source: BufferImageSource } | null =
    null;
  /** Texels of the textures per skin pixel (0 until the layout gives the scale). */
  private density = 0;
  /** The side of the textures, texels. */
  private side = 0;
  private readonly scoreFont: GlyphMap;
  /** Width and height of the accuracy's reference text, in skin pixels. */
  private readonly reference: { readonly width: number; readonly height: number };
  private frameWidth = 0;
  /** The score the pie was placed by (the accuracy below it moves with its height). */
  private placedFor = -1;
  /** Progress step and phase the fill was drawn for. */
  private shown = Number.NaN;

  constructor({ textures, ini }: HudSkin) {
    this.scoreFont = textures.font('score');
    // Measured as the accuracy counter lays the text out; never drawn.
    const reference = new SpriteText({
      glyphs: this.scoreFont,
      overlap: ini.fonts.scoreOverlap,
      originX: 1,
      originY: 0,
      fixedWidthDigits: true,
    });
    reference.setText(formatSkinAccuracy(PIE_REFERENCE_ACCURACY, 'lazer'));
    this.reference = { width: reference.width, height: reference.height };
    reference.container.destroy({ children: true });
    this.frame.anchor.set(0.5);
    this.fill.anchor.set(0.5);
    this.display.addChild(this.frame);
    this.underlay.addChild(this.fill);
  }

  /**
   * Makes the textures for a pie drawn `skinScale` output pixels per skin pixel, with texels
   * `TEXELS_PER_PIXEL` per output pixel: the border and centre dot once, and an empty fill that
   * `draw` fills in.
   */
  private setUpTextures(skinScale: number): void {
    const density = Math.max(1, skinScale * TEXELS_PER_PIXEL);
    if (density === this.density) return;
    this.density = density;
    this.side = Math.ceil(PIE_DIAMETER * density) + TEXTURE_MARGIN * 2;
    const side = this.side;
    const outline = new Uint8Array(side * side * 4);
    const reach = (PIE_DIAMETER / 2) * density;
    rasterize(
      outline,
      side,
      union(ring(reach, PIE_BORDER * density), disk((PIE_DOT / 2) * density)),
      { color: 0xffffff, alpha: 1 },
    );
    replaceTexture(this.frame, textureOf(outline, side));
    const pixels = new Uint8Array(side * side * 4);
    const source = new BufferImageSource({
      resource: pixels,
      width: side,
      height: side,
      alphaMode: 'premultiplied-alpha',
    });
    replaceTexture(this.fill, new Texture({ source }));
    this.fillPixels = { pixels, source };
    // The sprites are `side` texels across, which is this many skin pixels.
    this.frame.scale.set(1 / density);
    this.fill.scale.set(1 / density);
    // The fill has to be drawn again for the new textures.
    this.shown = Number.NaN;
  }

  layout({ frame }: FrameLayout): void {
    this.display.scale.set(frame.skinScale);
    this.underlay.scale.set(frame.skinScale);
    this.setUpTextures(frame.skinScale);
    this.frameWidth = skinFrameSize(frame).width;
    this.place(Math.max(0, this.placedFor));
  }

  /** The pie where a score of 0 puts it, its centre staying put. */
  naturalBox(frame: Layout): SkinBox {
    const centre = this.centre(skinFrameSize(frame).width, 0);
    const half = PIE_DIAMETER / 2;
    return {
      x: centre.x - half,
      y: centre.y - half,
      width: PIE_DIAMETER,
      height: PIE_DIAMETER,
      alignX: 0.5,
      alignY: 0.5,
    };
  }

  /** The pie's centre in a frame `frameWidth` skin pixels wide, below a score of `score`. */
  private centre(frameWidth: number, score: number): { x: number; y: number } {
    const top = accuracyTop(this.scoreFont, score);
    return {
      x: frameWidth - this.reference.width * ACCURACY_SCALE - PIE_GAP - PIE_DIAMETER / 2,
      y: top + (this.reference.height * ACCURACY_SCALE) / 2,
    };
  }

  /**
   * Left of the accuracy, vertically centred on it (lazer's `LegacySkin`).
   * It goes by the accuracy's starting text, so it stays put as the text
   * changes, but moves down with the score above the accuracy.
   */
  private place(score: number): void {
    this.placedFor = score;
    const centre = this.centre(this.frameWidth, score);
    this.frame.position.set(centre.x, centre.y);
    this.fill.position.copyFrom(this.frame.position);
  }

  update(state: Readonly<HudState>): void {
    const score = shownScore(state.score);
    if (score !== this.placedFor) this.place(score);
    this.draw(state.songProgress);
  }

  private draw(state: SongProgressState | null): void {
    const fillPixels = this.fillPixels;
    this.frame.visible = state !== null && fillPixels !== null;
    this.fill.visible = state !== null && fillPixels !== null;
    if (state === null || fillPixels === null) return;
    const step = Math.round(clamp01(state.progress) * PIE_STEPS);
    const key = state.intro ? -1 - step : step;
    if (key === this.shown) return;
    this.shown = key;
    const { pixels, source } = fillPixels;
    const span = pieSector(step / PIE_STEPS, state.intro);
    const paint = state.intro ? PIE_INTRO_COLOUR : PIE_PLAY_COLOUR;
    if (!span) {
      pixels.fill(0);
    } else {
      const radius = ((PIE_DIAMETER * PIE_FILL) / 2) * this.density;
      rasterize(pixels, this.side, sector(radius, span.start, span.end), paint);
    }
    source.update();
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
    this.underlay.visible = visible;
  }

  destroy(): void {
    replaceTexture(this.frame, Texture.EMPTY);
    replaceTexture(this.fill, Texture.EMPTY);
    this.display.destroy({ children: true });
    this.underlay.destroy({ children: true });
  }
}
