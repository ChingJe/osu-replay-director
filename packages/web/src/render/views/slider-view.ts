import { Container, Sprite, Texture } from 'pixi.js';
import type { BaseResult, Slider } from '@ord/core';
import {
  pathAngleAt,
  sliderProgressAt,
  sliderReverseArrowAngle,
  sliderStackedPositionAtProgress,
} from '@ord/core';
import { frameIndex } from '../animation.ts';
import type { RenderContext } from '../context.ts';
import type { SliderBody } from '../slider-body.ts';
import {
  HIT_FADE_OUT,
  approachCircleAlpha,
  approachCircleScale,
  circlePiece,
  createCirclePieceState,
  earlyFadeOf,
  shakeOffset,
} from '../anim/circle.ts';
import type { EarlyFade } from '../anim/circle.ts';
import { followCircle, followCircleEvents } from '../anim/follow-circle.ts';
import {
  ARROW_FADE,
  createSliderEndState,
  sliderBodyAlpha,
  sliderEnd,
  sliderEndAppearTime,
  sliderTick,
  sliderTickAppearTime,
  visibleSpanEnds,
} from '../anim/slider.ts';
import type { HiddenHeadFade } from '../anim/slider.ts';
import { rgbToTint } from '../context.ts';
import type { ObjectPlayState, PointJudgement } from '../types.ts';
import { CirclePiece } from './circle-piece.ts';
import { JudgementSprite } from './judgement-sprite.ts';
import { SliderMissMarks } from './slider-miss-marks.ts';
import type { ObjectView } from './object-view.ts';

const pieceState = createCirclePieceState();
const endState = createSliderEndState();
const tickState = { alpha: 0, scale: 1 };
const followState = { alpha: 0, scale: 1 };
const followEvents = { lastTick: 0, lastBreak: 0 };
const spanRange = { first: 0, last: -1 };

/** How long after its due time the circle/arrow of a span end can still be animating. */
const END_LINGER = Math.max(HIT_FADE_OUT, ARROW_FADE * 2);
/**
 * Most span ends drawn at once. Sliders with very short spans have many ends
 * still fading while new ones come due; beyond this the oldest are dropped.
 */
const MAX_END_SLOTS = 16;

/** A span-end circle with its reverse arrow. */
interface EndSlot {
  readonly piece: CirclePiece;
  readonly arrow: Sprite;
}

function centredSprite(texture: Texture | null): Sprite {
  const sprite = new Sprite(texture ?? Texture.EMPTY);
  sprite.anchor.set(0.5);
  sprite.visible = false;
  return sprite;
}

export class SliderView implements ObjectView<Slider> {
  private readonly context: RenderContext;
  /** In the objects layer: body, ticks, end circles, arrows, head. */
  private readonly container = new Container();
  private readonly tickLayer = new Container();
  private readonly endLayer = new Container();
  private readonly arrowLayer = new Container();
  /** In the slider ball layer: follow circle below the ball. */
  private readonly ballContainer = new Container();
  private readonly followCircle: Sprite;
  private readonly ball: Sprite;
  private readonly head: CirclePiece;
  private readonly approach: Sprite;
  private readonly judgement: JudgementSprite;
  /** The head's own judgement sprite (lazer without Classic), at the head. */
  private readonly headSprite: JudgementSprite;
  /** The head's fade under Classic. */
  private readonly headFade: EarlyFade = { start: 0, duration: 0 };
  /** What `headSprite` is given: the head's result and when it came. */
  private readonly headPlayed: { result: BaseResult | null; judgedTime: number | null } = {
    result: null,
    judgedTime: null,
  };
  private readonly missMarks: SliderMissMarks;
  /**
   * Pool of span-end sprites, grown on demand up to `MAX_END_SLOTS`. Every
   * frame the visible span ends take the first `endsShown` slots in order.
   */
  private readonly ends: EndSlot[] = [];
  private endsShown = 0;
  private tint = 0xffffff;
  private hiddenHead: HiddenHeadFade | null = null;
  private readonly ticks: Sprite[] = [];
  private tickCount = 0;
  /** Per tick: index into `slider.events` and the time it starts to appear. */
  private readonly tickEvent: number[] = [];
  private readonly tickAppear: number[] = [];
  /** Per span: index into `slider.events` of the repeat/tail that ends it. */
  private readonly endEvent: number[] = [];

  private slider: Slider | null = null;
  private body: SliderBody | null = null;
  private farX = 0;
  private farY = 0;
  private farArrowAngle = 0;
  private headArrowAngle = 0;

  constructor(context: RenderContext) {
    this.context = context;
    const textures = context.textures;

    this.container.addChild(this.tickLayer, this.endLayer, this.arrowLayer);
    this.head = new CirclePiece(context, true);
    this.head.addTo(this.container);
    // In the approach circle layer, above every object.
    this.approach = centredSprite(textures.image('approachcircle'));

    this.followCircle = centredSprite(null);
    this.ball = centredSprite(null);
    this.ballContainer.addChild(this.followCircle, this.ball);
    this.judgement = new JudgementSprite(context);
    this.headSprite = new JudgementSprite(context);
    this.missMarks = new SliderMissMarks(context);
  }

  attach(slider: Slider): void {
    const context = this.context;
    this.slider = slider;
    const tint = context.comboTint(slider.comboColourIndex);
    this.tint = tint;
    this.hiddenHead = context.hidden
      ? { appearTime: slider.time - context.preempt, preempt: context.preempt }
      : null;

    this.createBody();

    // Scoring points: ticks get a sprite each, repeats and the tail are looked up per span.
    const tickTexture = context.textures.image('sliderscorepoint') ?? Texture.EMPTY;
    this.tickCount = 0;
    for (let i = 0; i < slider.events.length; i++) {
      const event = slider.events[i]!;
      if (event.kind === 'tick') {
        const n = this.tickCount++;
        let sprite = this.ticks[n];
        if (!sprite) {
          sprite = centredSprite(tickTexture);
          this.ticks.push(sprite);
          this.tickLayer.addChild(sprite);
        }
        sprite.position.set(event.stackedPosition.x, event.stackedPosition.y);
        this.tickEvent[n] = i;
        this.tickAppear[n] = sliderTickAppearTime(
          event.time,
          slider.time + event.spanIndex * slider.spanDuration,
          event.spanIndex,
          context.preempt,
        );
      } else if (event.kind === 'repeat') {
        this.endEvent[event.spanIndex] = i;
      } else if (event.kind === 'tail') {
        this.endEvent[slider.slides - 1] = i;
      }
    }
    for (let n = this.tickCount; n < this.ticks.length; n++) this.ticks[n]!.visible = false;

    const far = sliderStackedPositionAtProgress(slider, 1);
    this.farX = far.x;
    this.farY = far.y;
    this.farArrowAngle = sliderReverseArrowAngle(slider, true);
    this.headArrowAngle = sliderReverseArrowAngle(slider, false);
    for (const end of this.ends) {
      end.piece.configure(context.sliderEnd, tint, 0);
      end.piece.hide();
      end.arrow.visible = false;
    }
    this.endsShown = 0;

    this.head.configure(context.sliderStart, tint, slider.comboNumber);
    this.head.setPosition(slider.stackedPosition.x, slider.stackedPosition.y);
    this.approach.tint = tint;

    this.ball.tint = context.ini.general.allowSliderBallTint
      ? tint
      : rgbToTint(context.ini.colours.sliderBall);
    this.followCircle.visible = false;
    this.ball.visible = false;

    this.container.zIndex = -slider.index;
    this.ballContainer.zIndex = -slider.index;
    this.approach.zIndex = -slider.index;
    context.layers.objects.addChild(this.container);
    context.layers.sliderBalls.addChild(this.ballContainer);
    context.layers.approachCircles.addChild(this.approach);
    this.judgement.attach(slider.index);
    this.headSprite.attach(slider.index);
    this.missMarks.attach();
  }

  private createBody(): void {
    const slider = this.slider;
    if (!slider) return;
    const context = this.context;
    this.body?.destroy();
    this.body = context.sliderBodies.create(slider, context.radius, context.pixelsPerUnit, {
      border: context.sliderBorder,
      track: context.sliderTrackOverride ?? context.comboColour(slider.comboColourIndex),
    });
    this.container.addChildAt(this.body.mesh, 0);
  }

  rescale(): void {
    // The body texture was rendered for the old resolution.
    this.createBody();
  }

  update(time: number, state: ObjectPlayState, shakeTime: number): void {
    const slider = this.slider;
    if (!slider) return;
    const context = this.context;
    const { preempt, fadeIn, hidden, modernSkin, circleScale } = context;
    const appearTime = slider.time - preempt;
    const points = state.sliderPoints;

    this.container.x = shakeOffset(time - shakeTime);

    this.body?.setAlpha(
      sliderBodyAlpha(time, slider.time, slider.endTime, preempt, fadeIn, hidden),
    );

    // Head.
    const headJudged = state.headJudgedTime !== null && time >= state.headJudgedTime;
    const headJudgement = headJudged ? (points?.[0] ?? null) : null;
    circlePiece(
      pieceState,
      time,
      appearTime,
      preempt,
      fadeIn,
      hidden,
      headJudgement,
      state.headJudgedTime ?? 0,
      modernSkin,
      earlyFadeOf(this.headFade, context.earlyFade, slider.time),
    );
    this.head.apply(pieceState, time - appearTime);

    // Under Hidden only the first object of the beatmap keeps its approach circle.
    const approachAlpha =
      (hidden && slider.index !== 0) || headJudgement !== null
        ? 0
        : approachCircleAlpha(time, slider.time, preempt, fadeIn);
    this.approach.visible = approachAlpha > 0;
    if (approachAlpha > 0) {
      this.approach.alpha = approachAlpha;
      this.approach.scale.set(circleScale * approachCircleScale(time, slider.time, preempt));
      this.approach.position.set(
        slider.stackedPosition.x + this.container.x,
        slider.stackedPosition.y,
      );
    }

    this.updateTicks(time, slider, points);
    this.updateEnds(time, slider, points);
    this.updateBall(time, slider, state);

    const end = slider.stackedEndPosition;
    this.judgement.update(time, state, end.x, end.y, slider.index);
    // Judged like a circle, the head's own sprite shows at the head and the slider has none.
    this.headPlayed.result = state.headResult;
    this.headPlayed.judgedTime = state.headJudgedTime;
    this.headSprite.update(
      time,
      this.headPlayed,
      slider.stackedPosition.x,
      slider.stackedPosition.y,
      slider.index,
    );
    this.missMarks.update(time, slider, state.sliderMisses);
  }

  private updateTicks(
    time: number,
    slider: Slider,
    points: readonly PointJudgement[] | null,
  ): void {
    const { hidden, circleScale, fadeMissedTicks } = this.context;
    for (let n = 0; n < this.tickCount; n++) {
      const sprite = this.ticks[n]!;
      const eventIndex = this.tickEvent[n]!;
      sliderTick(
        tickState,
        time,
        slider.events[eventIndex]!.time,
        this.tickAppear[n]!,
        hidden,
        points?.[eventIndex] ?? null,
        fadeMissedTicks,
      );
      sprite.visible = tickState.alpha > 0;
      if (sprite.visible) {
        sprite.alpha = tickState.alpha;
        sprite.scale.set(circleScale * tickState.scale);
      }
    }
  }

  private updateEnds(time: number, slider: Slider, points: readonly PointJudgement[] | null): void {
    const { preempt, fadeIn, circleScale } = this.context;
    const span = slider.spanDuration;
    for (let n = 0; n < this.endsShown; n++) {
      const end = this.ends[n]!;
      end.piece.hide();
      end.arrow.visible = false;
    }
    this.endsShown = 0;

    // Span ends that can be visible now: appeared already and not long past due.
    const range = visibleSpanEnds(
      spanRange,
      time - slider.time,
      span,
      slider.slides,
      END_LINGER,
      MAX_END_SLOTS,
    );
    for (let i = range.first; i <= range.last; i++) {
      const appear = sliderEndAppearTime(i, slider.time, span, preempt);
      const due = slider.time + (i + 1) * span;
      if (time < appear || time > due + END_LINGER) continue;
      sliderEnd(
        endState,
        time,
        appear,
        due,
        i === 0 ? fadeIn : 0,
        span,
        this.hiddenHead,
        points?.[this.endEvent[i]!] ?? null,
      );
      // Even spans end at the far end of the path, odd ones back at the head.
      const atFarEnd = i % 2 === 0;
      const end = this.endSlot(this.endsShown++);
      const x = atFarEnd ? this.farX : slider.stackedPosition.x;
      const y = atFarEnd ? this.farY : slider.stackedPosition.y;
      end.piece.setPosition(x, y);
      end.arrow.position.set(x, y);
      end.arrow.rotation = atFarEnd ? this.farArrowAngle : this.headArrowAngle;
      pieceState.alpha = endState.circleAlpha;
      pieceState.scale = endState.circleScale;
      pieceState.numberAlpha = 0;
      pieceState.numberScale = 1;
      end.piece.apply(pieceState, time - appear);
      // Only repeats have an arrow; the last span ends in the plain tail.
      const hasArrow = i < slider.slides - 1 && endState.arrowAlpha > 0;
      end.arrow.visible = hasArrow;
      if (hasArrow) {
        end.arrow.alpha = endState.arrowAlpha;
        end.arrow.scale.set(circleScale * endState.arrowScale);
      }
    }
  }

  private endSlot(index: number): EndSlot {
    let end = this.ends[index];
    if (!end) {
      const piece = new CirclePiece(this.context, false);
      piece.addTo(this.endLayer);
      piece.configure(this.context.sliderEnd, this.tint, 0);
      const arrow = centredSprite(this.context.textures.image('reversearrow'));
      this.arrowLayer.addChild(arrow);
      end = { piece, arrow };
      this.ends.push(end);
    }
    return end;
  }

  private updateBall(time: number, slider: Slider, state: ObjectPlayState): void {
    const context = this.context;
    const { circleScale } = context;
    // Latest collected tick or repeat for the follow circle's pulse, and the
    // latest missed point (a slider break) for its burst.
    const { lastTick, lastBreak } = followCircleEvents(
      followEvents,
      slider.events,
      state.sliderPoints,
      time,
    );
    followCircle(
      followState,
      time,
      slider.time,
      slider.endTime,
      state.tracking,
      state.trackingChangedAt,
      lastTick,
      lastBreak,
    );

    const ballVisible = time >= slider.time && time <= slider.endTime;
    const followVisible = followState.alpha > 0;
    this.ball.visible = ballVisible;
    this.followCircle.visible = followVisible;
    if (!ballVisible && !followVisible) return;

    const progress = sliderProgressAt(slider, time);
    const position = sliderStackedPositionAtProgress(slider, progress.pathProgress);
    this.ballContainer.position.set(position.x + this.container.x, position.y);

    if (ballVisible) {
      const frames = context.textures.animation('sliderb');
      const elapsed = time - slider.time;
      this.ball.texture =
        frames[
          frameIndex(elapsed, frames.length, context.textures.frameDuration('sliderb'), true)
        ] ?? Texture.EMPTY;
      // The sprite points along the path; on the way back it is mirrored when the skin asks for it.
      this.ball.rotation = pathAngleAt(slider.path, progress.pathProgress);
      const flip = progress.reversed && context.ini.general.sliderBallFlip;
      this.ball.scale.set(flip ? -circleScale : circleScale, circleScale);
    }
    if (followVisible) {
      const frames = context.textures.animation('sliderfollowcircle');
      this.followCircle.texture =
        frames[
          frameIndex(
            time - slider.time,
            frames.length,
            context.textures.frameDuration('sliderfollowcircle'),
            true,
          )
        ] ?? Texture.EMPTY;
      this.followCircle.alpha = followState.alpha;
      this.followCircle.scale.set(circleScale * followState.scale);
    }
  }

  detach(): void {
    this.slider = null;
    this.body?.destroy();
    this.body = null;
    this.container.removeFromParent();
    this.ballContainer.removeFromParent();
    this.approach.removeFromParent();
    this.approach.visible = false;
    this.judgement.detach();
    this.headSprite.detach();
    this.missMarks.detach();
  }

  destroy(): void {
    this.body?.destroy();
    this.body = null;
    this.container.destroy({ children: true });
    this.ballContainer.destroy({ children: true });
    this.approach.destroy();
    this.judgement.destroy();
    this.headSprite.destroy();
    this.missMarks.destroy();
  }
}
