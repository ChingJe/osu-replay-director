/**
 * The HUD: the skin's score, accuracy, song progress pie, combo and health
 * bar, the skip button and the break / intro countdown, and the
 * application's own widgets (key overlay, hit error bar, judgement counts,
 * score, accuracy, combo), each an independent {@link HudElement}. This puts
 * them into the scene (the skin's in stable's order, the widgets above) and
 * passes the layout and every frame's state on to all of them.
 */

import { Container } from 'pixi.js';
import type { HitWindows, SkinIni } from '@ord/core';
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
import type { Widget, WidgetRect } from './widget.ts';
import { WidgetAccuracy, WidgetCombo, WidgetScore } from './widget-counters.ts';
import { HitErrorBar } from './widget-hit-error.ts';
import { JudgementCounts } from './widget-judgements.ts';
import { KeyOverlay } from './widget-keys.ts';

/** The widgets, in the order they are stacked (bottom first). */
const WIDGET_IDS = [
  'keys',
  'hitError',
  'judgements',
  'score',
  'accuracy',
  'combo',
] as const satisfies readonly HudElementId[];

type WidgetId = (typeof WIDGET_IDS)[number];

/**
 * Where each widget is by default (in the pixels of a 1920x1080 frame) and
 * whether it shows: the layout editor's default layout, which shows the
 * skin's score, accuracy and combo rather than the widgets'.
 */
export const DEFAULT_WIDGETS: Readonly<
  Record<WidgetId, { readonly rect: WidgetRect; readonly visible: boolean }>
> = {
  keys: { rect: { x: 1832, y: 380, width: 72, height: 160 }, visible: true },
  hitError: { rect: { x: 760, y: 1018, width: 400, height: 44 }, visible: true },
  judgements: { rect: { x: 1590, y: 394, width: 200, height: 132 }, visible: true },
  score: { rect: { x: 1560, y: 14, width: 340, height: 70 }, visible: false },
  accuracy: { rect: { x: 1700, y: 86, width: 200, height: 44 }, visible: false },
  combo: { rect: { x: 24, y: 970, width: 220, height: 86 }, visible: false },
};

export class Hud {
  readonly container = new Container();
  private readonly elements: readonly HudElement[];

  constructor(textures: SkinTextures, ini: SkinIni, hitWindows: Readonly<HitWindows>) {
    const skin = { textures, ini };
    const score = new ScoreCounter(skin);
    const accuracy = new AccuracyCounter(skin);
    const progress = new SongProgressPie(skin);
    const health = new HealthBar(skin);
    const combo = new ComboCounter(skin);
    const skip = new SkipButton(skin);
    const countdown = new Countdown();
    const rect = (id: WidgetId) => DEFAULT_WIDGETS[id].rect;
    const byId: Record<WidgetId, Widget> = {
      keys: new KeyOverlay(rect('keys'), { counts: true }),
      hitError: new HitErrorBar(rect('hitError'), hitWindows, { ur: true }),
      judgements: new JudgementCounts(rect('judgements')),
      score: new WidgetScore(rect('score')),
      accuracy: new WidgetAccuracy(rect('accuracy')),
      combo: new WidgetCombo(rect('combo')),
    };
    const widgets = WIDGET_IDS.map((id) => {
      byId[id].setVisible(DEFAULT_WIDGETS[id].visible);
      return byId[id];
    });
    this.elements = [score, accuracy, progress, health, combo, skip, countdown, ...widgets];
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
      ...widgets.map((widget) => widget.display),
    );
  }

  /** Places every element in the output frame. */
  layout(frame: FrameLayout): void {
    for (const element of this.elements) element.layout(frame);
  }

  update(state: Readonly<HudState>, time: number): void {
    for (const element of this.elements) element.update(state, time);
  }

  /** Shows or hides the whole HUD (the "hide UI" toggle), leaving each element's own setting. */
  setShown(shown: boolean): void {
    this.container.visible = shown;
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
