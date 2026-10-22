/**
 * The HUD: the skin's score, accuracy, song progress pie, combo, health
 * bar and key overlay, the skip button and the break / intro countdown, the
 * application's own widgets (key overlay, hit error bar, judgement counts,
 * score, accuracy, combo) and its information widgets (pp, stars, BPM,
 * strain graph, leaderboard, player info, health, progress), each an
 * independent {@link HudElement}. This puts them into the scene (the skin's
 * in stable's order, the widgets above), places and shows them as the
 * layout asks (`HudOptions.elements`), and passes the layout and every
 * frame's state on to all of them.
 */

import { Container } from 'pixi.js';
import { INFO_WIDGET_IDS } from '@ord/core';
import type { ElementPlacement, HitWindows, SkinIni } from '@ord/core';
import type { SkinTextures } from '../skin-textures.ts';
import type { HudState } from '../types.ts';
import { AccuracyCounter } from './accuracy.ts';
import { ComboCounter } from './combo.ts';
import { Countdown } from './countdown.ts';
import type { FrameLayout, HudElement, HudElementId } from './element.ts';
import { HealthBar } from './health.ts';
import { DEFAULT_INFO_WIDGETS, createInfoWidget } from './info-widgets.ts';
import type { InfoWidgetOptions } from './info-widgets.ts';
import { SkinKeyOverlay } from './skin-keys.ts';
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

/** The skin's elements that are not shown unless the layout asks for them. */
const HIDDEN_SKIN_ELEMENTS: ReadonlySet<HudElementId> = new Set(['skinKeys']);

/** How the HUD is set up. */
export interface HudOptions {
  /**
   * Where each element is and whether it shows, by its id (`ExportLook.elements`): ids the HUD
   * does not know are ignored, and an element not listed keeps its default. The skin's elements
   * keep the skin's places; only whether they show is taken from here.
   */
  readonly elements?: Readonly<Record<string, ElementPlacement>>;
  /** The information widgets' options. */
  readonly infoWidgets?: InfoWidgetOptions;
}

export class Hud {
  readonly container = new Container();
  private readonly elements: readonly HudElement[];

  constructor(
    textures: SkinTextures,
    ini: SkinIni,
    hitWindows: Readonly<HitWindows>,
    options: HudOptions = {},
  ) {
    const skin = { textures, ini };
    const score = new ScoreCounter(skin);
    const accuracy = new AccuracyCounter(skin);
    const progress = new SongProgressPie(skin);
    const health = new HealthBar(skin);
    const combo = new ComboCounter(skin);
    const keys = new SkinKeyOverlay(skin);
    const skip = new SkipButton(skin);
    const countdown = new Countdown();
    const placements = options.elements ?? {};
    const placement = (id: HudElementId): ElementPlacement | undefined =>
      Object.hasOwn(placements, id) ? placements[id] : undefined;
    const rect = (id: WidgetId) => placement(id)?.rect ?? DEFAULT_WIDGETS[id].rect;
    const byId: Record<WidgetId, Widget> = {
      keys: new KeyOverlay(rect('keys'), { counts: true }),
      hitError: new HitErrorBar(rect('hitError'), hitWindows, { ur: true }),
      judgements: new JudgementCounts(rect('judgements')),
      score: new WidgetScore(rect('score')),
      accuracy: new WidgetAccuracy(rect('accuracy')),
      combo: new WidgetCombo(rect('combo')),
    };
    const widgets = WIDGET_IDS.map((id) => {
      byId[id].setVisible(placement(id)?.visible ?? DEFAULT_WIDGETS[id].visible);
      return byId[id];
    });
    const infoWidgets = INFO_WIDGET_IDS.map((id) => {
      const defaults = DEFAULT_INFO_WIDGETS[id];
      const widget = createInfoWidget(
        id,
        placement(id)?.rect ?? defaults.rect,
        options.infoWidgets,
      );
      widget.setVisible(placement(id)?.visible ?? defaults.visible);
      return widget;
    });
    const skinElements = [score, accuracy, progress, health, combo, keys];
    for (const element of [...skinElements, skip, countdown]) {
      element.setVisible(placement(element.id)?.visible ?? !HIDDEN_SKIN_ELEMENTS.has(element.id));
    }
    this.elements = [...skinElements, skip, countdown, ...widgets, ...infoWidgets];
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
      keys.display,
      skip.display,
      countdown.display,
      ...widgets.map((widget) => widget.display),
      ...infoWidgets.map((widget) => widget.display),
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
