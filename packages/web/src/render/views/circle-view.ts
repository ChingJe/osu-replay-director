import { Container, Sprite, Texture } from 'pixi.js';
import { isHit } from '@ord/core';
import type { HitCircle } from '@ord/core';
import type { RenderContext } from '../context.ts';
import {
  approachCircleAlpha,
  approachCircleScale,
  circlePiece,
  createCirclePieceState,
  earlyFadeOf,
  shakeOffset,
} from '../anim/circle.ts';
import type { EarlyFade } from '../anim/circle.ts';
import type { ObjectPlayState } from '../types.ts';
import { CirclePiece } from './circle-piece.ts';
import { JudgementSprite } from './judgement-sprite.ts';
import type { ObjectView } from './object-view.ts';

const pieceState = createCirclePieceState();

export class CircleView implements ObjectView<HitCircle> {
  private readonly context: RenderContext;
  private readonly container = new Container();
  private readonly piece: CirclePiece;
  private readonly approach = new Sprite();
  private readonly judgement: JudgementSprite;
  private object: HitCircle | null = null;
  private readonly fade: EarlyFade = { start: 0, duration: 0 };

  constructor(context: RenderContext) {
    this.context = context;
    this.piece = new CirclePiece(context, true);
    this.piece.addTo(this.container);
    this.approach.anchor.set(0.5);
    this.approach.texture = context.textures.image('approachcircle') ?? Texture.EMPTY;
    this.approach.visible = false;
    this.judgement = new JudgementSprite(context);
  }

  attach(object: HitCircle): void {
    const context = this.context;
    this.object = object;
    const tint = context.comboTint(object.comboColourIndex);
    this.piece.configure(context.hitCircle, tint, object.comboNumber);
    this.approach.tint = tint;
    // Earlier objects are drawn above later ones.
    this.container.zIndex = -object.index;
    this.approach.zIndex = -object.index;
    context.layers.objects.addChild(this.container);
    context.layers.approachCircles.addChild(this.approach);
    this.judgement.attach(object.index);
  }

  update(time: number, state: ObjectPlayState, shakeTime: number): void {
    const object = this.object;
    if (!object) return;
    const { preempt, fadeIn, hidden, modernSkin, circleScale } = this.context;
    const appearTime = object.time - preempt;
    const judgedTime = state.result === null ? null : state.judgedTime;
    const judged = judgedTime !== null && time >= judgedTime;
    const judgement = judged && state.result !== null ? isHit(state.result) : null;

    circlePiece(
      pieceState,
      time,
      appearTime,
      preempt,
      fadeIn,
      hidden,
      judgement,
      judgedTime ?? 0,
      modernSkin,
      earlyFadeOf(this.fade, this.context.earlyFade, object.time),
    );
    this.piece.apply(pieceState, time - appearTime);

    // Under Hidden only the first object of the beatmap keeps its approach circle.
    const approachAlpha =
      (hidden && object.index !== 0) || judged
        ? 0
        : approachCircleAlpha(time, object.time, preempt, fadeIn);
    this.approach.visible = approachAlpha > 0;
    if (approachAlpha > 0) {
      this.approach.alpha = approachAlpha;
      this.approach.scale.set(circleScale * approachCircleScale(time, object.time, preempt));
    }

    const position = object.stackedPosition;
    this.container.position.set(position.x + shakeOffset(time - shakeTime), position.y);
    this.approach.position.copyFrom(this.container.position);
    this.judgement.update(time, state, position.x, position.y, object.index);
  }

  rescale(): void {
    // Nothing depends on the view size.
  }

  detach(): void {
    this.object = null;
    this.container.removeFromParent();
    this.approach.removeFromParent();
    this.approach.visible = false;
    this.judgement.detach();
  }

  destroy(): void {
    this.container.destroy({ children: true });
    this.approach.destroy();
    this.judgement.destroy();
  }
}
