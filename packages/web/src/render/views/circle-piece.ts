/** The sprites of one circle: tinted circle, overlay and (optionally) the combo number. */

import { Sprite, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import { frameIndex } from '../animation.ts';
import type { CircleSkin, RenderContext } from '../context.ts';
import { SpriteText } from '../sprite-text.ts';
import type { CirclePieceState } from '../anim/circle.ts';

/** Combo numbers are drawn at this fraction of the circle scale. */
const NUMBER_SCALE = 0.8;
/** `hitcircleoverlay` animations run at 2 frames per second regardless of `AnimationFramerate`. */
const OVERLAY_FRAME_DURATION = 500;

function centred(): Sprite {
  const sprite = new Sprite();
  sprite.anchor.set(0.5);
  return sprite;
}

export class CirclePiece {
  private readonly context: RenderContext;
  private readonly circle = centred();
  private readonly overlay = centred();
  private readonly number: SpriteText | null;
  private overlayFrames: readonly Texture[] = [];

  /** @param withNumber Whether this piece can show a combo number (heads and circles). */
  constructor(context: RenderContext, withNumber: boolean) {
    this.context = context;
    this.number = withNumber
      ? new SpriteText({
          glyphs: context.textures.font('hitCircle'),
          overlap: context.ini.fonts.hitCircleOverlap,
          originX: 0.5,
          originY: 0.5,
        })
      : null;
  }

  /** Adds the sprites to `parent` in drawing order. */
  addTo(parent: Container): void {
    parent.addChild(this.circle);
    if (this.number && this.context.ini.general.hitCircleOverlayAboveNumber) {
      parent.addChild(this.number.container, this.overlay);
    } else {
      parent.addChild(this.overlay);
      if (this.number) parent.addChild(this.number.container);
    }
  }

  /** Sets what the piece shows. `comboNumber` is ignored by pieces without a number. */
  configure(skin: CircleSkin, tint: number, comboNumber: number): void {
    this.circle.texture = skin.circle ?? Texture.EMPTY;
    this.circle.tint = tint;
    this.overlayFrames = skin.overlay;
    this.overlay.texture = skin.overlay[0] ?? Texture.EMPTY;
    this.number?.setText(String(comboNumber));
  }

  setPosition(x: number, y: number): void {
    this.circle.position.set(x, y);
    this.overlay.position.set(x, y);
    this.number?.container.position.set(x, y);
  }

  /**
   * @param overlayElapsed Milliseconds since the piece began to appear, for the overlay animation.
   */
  apply(state: CirclePieceState, overlayElapsed: number): void {
    const visible = state.alpha > 0;
    const scale = this.context.circleScale * state.scale;
    this.circle.visible = visible;
    this.overlay.visible = visible;
    if (visible) {
      this.circle.alpha = state.alpha;
      this.circle.scale.set(scale);
      this.overlay.alpha = state.alpha;
      this.overlay.scale.set(scale);
      const frames = this.overlayFrames;
      if (frames.length > 1) {
        this.overlay.texture =
          frames[frameIndex(overlayElapsed, frames.length, OVERLAY_FRAME_DURATION, true)]!;
      }
    }
    if (this.number) {
      const container = this.number.container;
      container.visible = state.numberAlpha > 0;
      container.alpha = state.numberAlpha;
      container.scale.set(this.context.circleScale * NUMBER_SCALE * state.numberScale);
    }
  }

  hide(): void {
    this.circle.visible = false;
    this.overlay.visible = false;
    if (this.number) this.number.container.visible = false;
  }
}
