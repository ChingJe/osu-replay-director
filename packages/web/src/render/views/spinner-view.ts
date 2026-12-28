/**
 * The spinner view. Its layout follows osu!lazer's `LegacySpinner`
 * (Copyright (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { PLAYFIELD_HEIGHT } from '@ord/core';
import type { Spinner } from '@ord/core';
import type { RenderContext } from '../context.ts';
import { rgbToTint } from '../context.ts';
import { PLAYFIELD_Y_SHIFT, SKIN_TO_VIRTUAL, VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from '../layout.ts';
import { SpriteText } from '../sprite-text.ts';
import { clamp01, easeOutQuad } from '../anim/easing.ts';
import {
  spinnerAlpha,
  spinnerApproachScale,
  spinnerBonusLook,
  spinnerClear,
  spinnerSpinAlpha,
} from '../anim/spinner.ts';
import type { ObjectPlayState } from '../types.ts';
import { JudgementSprite } from './judgement-sprite.ts';
import type { ObjectView } from './object-view.ts';

/**
 * Spinner layout constants, in virtual (640x480) pixels. Stable positions
 * spinner parts in screen space; the values are those of osu!lazer's
 * `LegacySpinner`.
 */
const CENTRE_X = VIRTUAL_WIDTH / 2;
/** The disc is centred on the playfield centre. */
const CENTRE_Y = (VIRTUAL_HEIGHT - PLAYFIELD_HEIGHT) / 2 + PLAYFIELD_Y_SHIFT + PLAYFIELD_HEIGHT / 2;
const TOP_OFFSET = 45 - 16;
const SPIN_Y = TOP_OFFSET + 335;
const CLEAR_Y = TOP_OFFSET + 115;
const BONUS_Y = TOP_OFFSET + 299;
const RPM_BACKGROUND_X = CENTRE_X - 87;
const RPM_BACKGROUND_Y = 445;
const RPM_TEXT_X = CENTRE_X + 80;
const RPM_TEXT_Y = 448;
/** The metre of old-style spinners fills in this many steps. */
const METRE_STEPS = 10;
/** Tint of the glow of new-style spinners. */
const GLOW_TINT = 0x0397ff;

const clearState = { alpha: 0, scale: 1 };
const bonusLook = { alpha: 0, scale: 1, absolute: false };

function sprite(texture: Texture | null, parent: Container): Sprite {
  const result = new Sprite(texture ?? Texture.EMPTY);
  result.anchor.set(0.5);
  result.scale.set(SKIN_TO_VIRTUAL);
  parent.addChild(result);
  return result;
}

/**
 * A spinner in either of stable's two layouts: the old style when the skin
 * has `spinner-background`, otherwise the new style. The two sets of sprites
 * are never mixed.
 */
export class SpinnerView implements ObjectView<Spinner> {
  private readonly context: RenderContext;
  private readonly container = new Container();
  private readonly oldStyle: boolean;
  private readonly hasMiddle2: boolean;
  private readonly fade: Graphics | null = null;

  // Old style.
  private readonly disc: Sprite | null = null;
  private readonly metre: Sprite | null = null;
  private readonly metreMask: Graphics | null = null;
  private metreTop = 0;
  private metreHeight = 0;
  /** Bars of the metre currently revealed by the mask; -1 before the first update. */
  private metreStep = -1;

  // New style.
  private readonly discGroup: Container | null = null;
  private readonly glow: Sprite | null = null;
  private readonly bottom: Sprite | null = null;
  private readonly top: Sprite | null = null;
  private readonly middle: Sprite | null = null;
  private readonly middle2: Sprite | null = null;

  private readonly approach: Sprite;
  private readonly spin: Sprite;
  private readonly clear: Sprite;
  /** The spins a minute and the skin's picture behind them. */
  private readonly rpm = new Container();
  private readonly rpmText: SpriteText;
  private readonly bonusText: SpriteText;
  private readonly judgement: JudgementSprite;
  private object: Spinner | null = null;
  private shownRpm = -1;

  constructor(context: RenderContext) {
    this.context = context;
    const textures = context.textures;
    const root = this.container;
    this.oldStyle = textures.image('spinner-background') !== null;
    this.hasMiddle2 = textures.image('spinner-middle2') !== null;

    if (context.ini.general.spinnerFadePlayfield) {
      // Covers the screen however wide it is; the layer is in virtual pixels.
      this.fade = new Graphics().rect(-4000, -1000, 8640, 2480).fill(0x000000);
      root.addChild(this.fade);
    }

    if (this.oldStyle) {
      const background = sprite(textures.image('spinner-background'), root);
      background.position.set(CENTRE_X, CENTRE_Y);
      background.tint = rgbToTint(context.ini.colours.spinnerBackground);
      this.disc = sprite(textures.image('spinner-circle'), root);
      this.disc.position.set(CENTRE_X, CENTRE_Y);

      const metreTexture = textures.image('spinner-metre');
      if (metreTexture) {
        // Anchored to the top left of the virtual screen, as in stable.
        this.metre = new Sprite(metreTexture);
        this.metre.scale.set(SKIN_TO_VIRTUAL);
        this.metre.position.set(0, TOP_OFFSET);
        this.metreTop = TOP_OFFSET;
        this.metreHeight = metreTexture.height * SKIN_TO_VIRTUAL;
        this.metreMask = new Graphics();
        this.metre.mask = this.metreMask;
        root.addChild(this.metre, this.metreMask);
      }
    } else {
      this.discGroup = new Container();
      this.discGroup.position.set(CENTRE_X, CENTRE_Y);
      root.addChild(this.discGroup);
      const part = (
        name:
          'spinner-glow' | 'spinner-bottom' | 'spinner-top' | 'spinner-middle' | 'spinner-middle2',
      ): Sprite => {
        const result = sprite(textures.image(name), this.discGroup!);
        result.scale.set(1);
        return result;
      };
      this.glow = part('spinner-glow');
      this.glow.blendMode = 'add';
      this.glow.tint = GLOW_TINT;
      this.bottom = part('spinner-bottom');
      this.top = part('spinner-top');
      this.middle = part('spinner-middle');
      this.middle2 = part('spinner-middle2');
    }

    this.approach = sprite(textures.image('spinner-approachcircle'), root);
    this.approach.position.set(CENTRE_X, CENTRE_Y);
    this.spin = sprite(textures.image('spinner-spin'), root);
    this.spin.position.set(CENTRE_X, SPIN_Y);
    this.clear = sprite(textures.image('spinner-clear'), root);
    this.clear.position.set(CENTRE_X, CLEAR_Y);

    const rpmBackground = new Sprite(textures.image('spinner-rpm') ?? Texture.EMPTY);
    rpmBackground.scale.set(SKIN_TO_VIRTUAL);
    rpmBackground.position.set(RPM_BACKGROUND_X, RPM_BACKGROUND_Y);
    this.rpm.addChild(rpmBackground);
    this.rpmText = new SpriteText({
      glyphs: textures.font('score'),
      overlap: context.ini.fonts.scoreOverlap,
      originX: 1,
      originY: 0,
    });
    this.rpmText.container.scale.set(SKIN_TO_VIRTUAL * 0.9);
    this.rpmText.container.position.set(RPM_TEXT_X, RPM_TEXT_Y);
    this.rpm.addChild(this.rpmText.container);
    root.addChild(this.rpm);

    // Drawn over the other parts of the spinner, as lazer does.
    this.bonusText = new SpriteText({
      glyphs: textures.font('score'),
      overlap: context.ini.fonts.scoreOverlap,
      originX: 0.5,
      originY: 0.5,
    });
    this.bonusText.container.position.set(CENTRE_X, BONUS_Y);
    root.addChild(this.bonusText.container);

    this.judgement = new JudgementSprite(context);
  }

  attach(object: Spinner): void {
    this.object = object;
    this.shownRpm = -1;
    this.metreStep = -1;
    this.container.zIndex = -object.index;
    this.context.layers.spinners.addChild(this.container);
    this.judgement.attach(object.index);
  }

  update(time: number, state: ObjectPlayState): void {
    const object = this.object;
    if (!object) return;
    const alpha = spinnerAlpha(time, object.time, object.endTime);
    this.container.visible = alpha > 0;
    if (alpha > 0) {
      this.container.alpha = alpha;
      const progress = clamp01(state.spinnerProgress);
      const rotation = state.spinnerRotation;

      if (this.disc) this.disc.rotation = rotation;
      if (this.metre && this.metreMask) {
        // Revealed from the bottom up, one bar at a time.
        const step = Math.floor(progress * METRE_STEPS);
        if (step !== this.metreStep) {
          this.metreStep = step;
          const shown = (step / METRE_STEPS) * this.metreHeight;
          this.metreMask
            .clear()
            .rect(0, this.metreTop + this.metreHeight - shown, VIRTUAL_WIDTH, shown)
            .fill(0xffffff);
          this.metre.visible = shown > 0;
        }
      }
      if (this.discGroup) {
        this.discGroup.scale.set(SKIN_TO_VIRTUAL * (0.8 + 0.2 * easeOutQuad(progress)));
        this.glow!.alpha = progress;
        // With `spinner-middle2` that piece shows the true rotation and the top turns at half speed.
        const topRotation = this.hasMiddle2 ? rotation / 2 : rotation;
        this.top!.rotation = topRotation;
        this.middle2!.rotation = rotation;
        this.bottom!.rotation = topRotation / 3;
        // The centre piece turns red as time runs out.
        const elapsed = clamp01((time - object.time) / Math.max(1, object.endTime - object.time));
        const fade = Math.round(255 * (1 - elapsed));
        this.middle!.tint = 0xff0000 | (fade << 8) | fade;
      }

      this.approach.visible = !this.context.hidden && time >= object.time && time <= object.endTime;
      if (this.approach.visible) {
        this.approach.scale.set(
          SKIN_TO_VIRTUAL * spinnerApproachScale(time, object.time, object.endTime),
        );
      }

      const cleared = state.spinnerClearedAt !== null && time >= state.spinnerClearedAt;
      this.spin.visible = !cleared;
      this.spin.alpha = spinnerSpinAlpha(time, object.time, object.endTime);
      spinnerClear(clearState, time, state.spinnerClearedAt);
      this.clear.visible = clearState.alpha > 0;
      this.clear.alpha = clearState.alpha;
      this.clear.scale.set(SKIN_TO_VIRTUAL * clearState.scale);

      this.rpm.visible = this.context.showSpinRate;
      const rpm = Math.max(0, Math.trunc(state.spinnerRpm));
      if (rpm !== this.shownRpm) {
        this.shownRpm = rpm;
        this.rpmText.setText(String(rpm));
      }

      const bonus = state.spinnerBonus;
      spinnerBonusLook(bonusLook, time, bonus?.time ?? null, bonus?.max ?? false);
      this.bonusText.container.visible = bonusLook.alpha > 0;
      if (bonus && bonusLook.alpha > 0) {
        this.bonusText.setText(String(bonus.score));
        this.bonusText.container.alpha = bonusLook.alpha;
        this.bonusText.container.scale.set(
          bonusLook.absolute ? bonusLook.scale : SKIN_TO_VIRTUAL * bonusLook.scale,
        );
      }
    }

    const position = object.stackedPosition;
    this.judgement.update(time, state, position.x, position.y, object.index);
  }

  rescale(): void {
    // Nothing depends on the view size.
  }

  detach(): void {
    this.object = null;
    this.container.removeFromParent();
    this.judgement.detach();
  }

  destroy(): void {
    this.container.destroy({ children: true });
    this.judgement.destroy();
  }
}
