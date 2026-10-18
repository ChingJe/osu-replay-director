/**
 * The HUD: score, accuracy, the song progress pie, combo, health bar, the
 * skip button and the break / intro countdown, each an independent
 * {@link HudElement}. This puts them into the scene in stable's order and
 * passes the layout and every frame's state on to all of them.
 */

import { Container } from 'pixi.js';
import type { SkinIni } from '@ord/core';
import type { SkinTextures } from '../skin-textures.ts';
import type { HudState } from '../types.ts';
import { AccuracyCounter } from './accuracy.ts';
import { ComboCounter } from './combo.ts';
import { Countdown } from './countdown.ts';
import type { FrameLayout, HudElement, HudElementId } from './element.ts';
import { HealthBar } from './health.ts';
import { SongProgressPie } from './progress.ts';
import { ScoreCounter } from './score.ts';
import { SkipButton } from './skip.ts';

export class Hud {
  readonly container = new Container();
  private readonly elements: readonly HudElement[];

  constructor(textures: SkinTextures, ini: SkinIni) {
    const skin = { textures, ini };
    const score = new ScoreCounter(skin);
    const accuracy = new AccuracyCounter(skin);
    const progress = new SongProgressPie(skin);
    const health = new HealthBar(skin);
    const combo = new ComboCounter(skin);
    const skip = new SkipButton(skin);
    const countdown = new Countdown();
    this.elements = [score, accuracy, progress, health, combo, skip, countdown];
    // As in stable, the health bar is in front of the score, the accuracy and
    // the pie's fill, so that a skin's full-window `scorebar-bg` can frame
    // them; the pie's border and dot are in front of the health bar (stable
    // footage with XooMoon: the dot shows over an opaque part of
    // `scorebar-bg`, the fill only where that is translucent).
    this.container.addChild(
      score.display,
      accuracy.display,
      progress.underlay,
      health.display,
      progress.display,
      combo.display,
      skip.display,
      countdown.display,
    );
  }

  /** Places every element in the output frame. */
  layout(frame: FrameLayout): void {
    for (const element of this.elements) element.layout(frame);
  }

  update(state: Readonly<HudState>, time: number): void {
    for (const element of this.elements) element.update(state, time);
  }

  /** Shows or hides one element from now on. */
  setVisible(id: HudElementId, visible: boolean): void {
    for (const element of this.elements) if (element.id === id) element.setVisible(visible);
  }

  /** Forgets what happened in an earlier attempt (the combo pop in flight). */
  reset(): void {
    for (const element of this.elements) element.reset?.();
  }

  destroy(): void {
    for (const element of this.elements) element.destroy();
    this.container.destroy({ children: true });
  }
}
