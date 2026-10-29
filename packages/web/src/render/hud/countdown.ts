/**
 * The break / intro countdown: built in (no skin element), white and
 * translucent, in the middle of the output frame. Sizes in skin pixels, so it
 * grows with the frame like the rest of the HUD.
 */

import { Container, Graphics, Text } from 'pixi.js';
import { clamp01 } from '../anim/easing.ts';
import type { HudState } from '../types.ts';
import { skinFrameSize } from './element.ts';
import type { FrameLayout, HudElement, SkinBox } from './element.ts';
import type { Layout } from '../layout.ts';

const COUNTDOWN = {
  fontSize: 84,
  /** Full length and thickness of the bar, and its distance below the centre. */
  barWidth: 260,
  barHeight: 6,
  barY: 46,
  alpha: 0.8,
} as const;

export class Countdown implements HudElement {
  readonly display = new Container();
  private readonly root = new Container();
  private readonly text: Text;
  private readonly bar = new Graphics();
  private shown = -1;

  constructor() {
    this.text = new Text({
      text: '',
      style: {
        fontFamily: 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        fontSize: COUNTDOWN.fontSize,
        fontWeight: '600',
        fill: 0xffffff,
      },
    });
    this.text.anchor.set(0.5);
    // Drawn at full length around x = 0, so scaling x shortens it from both ends.
    this.bar
      .rect(-COUNTDOWN.barWidth / 2, 0, COUNTDOWN.barWidth, COUNTDOWN.barHeight)
      .fill(0xffffff);
    this.bar.position.set(0, COUNTDOWN.barY);
    this.root.addChild(this.text, this.bar);
    this.root.visible = false;
    this.display.addChild(this.root);
  }

  layout({ frame, resolution }: FrameLayout): void {
    this.display.scale.set(frame.skinScale);
    const size = skinFrameSize(frame);
    this.root.position.set(size.width / 2, size.height / 2);
    // The text is rasterised: keep it sharp at whatever size the HUD is scaled to.
    this.text.resolution = Math.max(1, frame.skinScale * resolution);
  }

  /** The number and the bar in the middle of the frame, their centre staying put. */
  naturalBox(frame: Layout): SkinBox {
    const size = skinFrameSize(frame);
    // The number's line (as tall as the font's size) above the bar's bottom.
    const top = -COUNTDOWN.fontSize / 2;
    const bottom = COUNTDOWN.barY + COUNTDOWN.barHeight;
    return {
      x: size.width / 2 - COUNTDOWN.barWidth / 2,
      y: size.height / 2 + top,
      width: COUNTDOWN.barWidth,
      height: bottom - top,
      alignX: 0.5,
      alignY: 0.5,
    };
  }

  update(state: Readonly<HudState>): void {
    const countdown = state.countdown;
    this.root.visible = countdown !== null && countdown.alpha > 0;
    if (countdown === null || !this.root.visible) return;
    this.root.alpha = COUNTDOWN.alpha * clamp01(countdown.alpha);
    if (countdown.remainingSeconds !== this.shown) {
      this.shown = countdown.remainingSeconds;
      this.text.text = String(countdown.remainingSeconds);
    }
    this.bar.scale.x = clamp01(countdown.progress);
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}
