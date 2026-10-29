/**
 * The HUD's style renderers: for each style of core's registry (`BUILTIN_STYLES`) the renderer
 * can draw, how to make an element in it. A style is drawn either in a box (the application's
 * widgets: drawn at their natural size in reference pixels and scaled to the element's
 * rectangle) or where it places itself (the skin's elements and the countdown; see
 * `placement.ts`).
 *
 * Adding a style is a module that draws it (a `HudElement`) and one line below; core lists the
 * style and its options. An element whose style the renderer does not draw (a profile made by a
 * newer version, a style not implemented yet) is drawn in its type's default style with its
 * default options, with core's warning (`resolveStyle`); one whose type has no style drawn is
 * left out, with a warning too.
 */

import {
  BUILTIN_ELEMENTS,
  BUILTIN_PRESETS,
  BUILTIN_STYLES,
  createStyleRegistry,
  resolveOptions,
  resolveStyle,
} from '@ord/core';
import type {
  ComponentTheme,
  HitWindows,
  LayoutRect,
  OptionValue,
  OptionValues,
  PlacedElement,
  StyleDefinition,
  StyledType,
  StyleWarning,
} from '@ord/core';
import { AccuracyCounter } from './accuracy.ts';
import { ComboCounter } from './combo.ts';
import { Countdown } from './countdown.ts';
import type { HudElement, HudSkin } from './element.ts';
import { HealthBar } from './health.ts';
import { SongProgressPie } from './progress.ts';
import { ScoreCounter } from './score.ts';
import { SkinKeyOverlay } from './skin-keys.ts';
import { SkipButton } from './skip.ts';
import type { WidgetColours } from './widget.ts';
import { optionColour, panelLook } from './panel.ts';
import { ComboBox, PpBox, PpFc, PpPlain } from './widget-boxes.ts';
import { CardBoard } from './widget-board-cards.ts';
import { AvatarBoard, CompactBoard } from './widget-board-rows.ts';
import { KeyTrail } from './widget-key-trail.ts';
import { MapInfoBar } from './widget-map-info.ts';
import { StrainArea } from './widget-strain-area.ts';
import { AccuracySmall, ComboSmall, ScoreSmall } from './widget-small.ts';
import { UrBox } from './widget-ur-box.ts';
import { WidgetAccuracy, WidgetCombo, WidgetScore } from './widget-counters.ts';
import { HitErrorBar } from './widget-hit-error.ts';
import { BpmWidget, HealthWidget, PpWidget, ProgressWidget, StarsWidget } from './widget-info.ts';
import { JudgementCounts } from './widget-judgements.ts';
import { KeyOverlay } from './widget-keys.ts';
import { LeaderboardWidget } from './widget-leaderboard.ts';
import { PlayerInfoWidget } from './widget-player.ts';
import { StrainGraphWidget } from './widget-strain.ts';

/**
 * What an element is made from: the skin, the play's hit windows, the theme and its colours as
 * the first widgets take them.
 */
export interface HudStyleContext {
  readonly skin: HudSkin;
  readonly hitWindows: Readonly<HitWindows>;
  readonly theme: Readonly<ComponentTheme>;
  readonly colours: WidgetColours;
}

/** Makes an element of a style, with the style's option values (all given and valid). */
type CreateElement = (context: HudStyleContext, options: OptionValues) => HudElement;

/** Makes an element drawn in a box, at the box's natural size (reference pixels). */
type CreateBoxed = (
  context: HudStyleContext,
  options: OptionValues,
  size: Readonly<LayoutRect>,
) => HudElement;

/**
 * How a style is drawn: `box`, at its natural size scaled to the element's rectangle, which is
 * `defaultBox` when the element has none; `anchored`, where it places itself.
 */
export type HudStyle =
  | {
      readonly placement: 'box';
      readonly defaultBox: Readonly<LayoutRect>;
      readonly create: CreateBoxed;
    }
  | { readonly placement: 'anchored'; readonly create: CreateElement };

const STYLES = new Map<string, HudStyle>();

/** The default box of a built-in element in style `styleId`. */
function builtinBox(styleId: string): Readonly<LayoutRect> {
  const rect = BUILTIN_ELEMENTS.find((element) => element.styleId === styleId)?.rect;
  if (rect == null) throw new Error(`${styleId} is not the style of a widget of the layout`);
  return rect;
}

/**
 * The default box of a style no built-in element has: its box in the first built-in preset that
 * uses it, else `fallback`.
 */
function presetBox(styleId: string, fallback?: LayoutRect): Readonly<LayoutRect> {
  for (const preset of BUILTIN_PRESETS) {
    const rect = preset.layout.elements.find((element) => element.styleId === styleId)?.rect;
    if (rect != null) return rect;
  }
  if (fallback === undefined) throw new Error(`${styleId} has no default box`);
  return fallback;
}

function inBox(styleId: string, create: CreateBoxed, defaultBox = builtinBox(styleId)): void {
  STYLES.set(styleId, { placement: 'box', defaultBox, create });
}

function anchored(styleId: string, create: CreateElement): void {
  STYLES.set(styleId, { placement: 'anchored', create });
}

anchored('builtin:score.skin', ({ skin }) => new ScoreCounter(skin));
anchored('builtin:accuracy.skin', ({ skin }) => new AccuracyCounter(skin));
anchored('builtin:progress.skin', ({ skin }) => new SongProgressPie(skin));
anchored('builtin:health.skin', ({ skin }) => new HealthBar(skin));
anchored('builtin:combo.skin', ({ skin }) => new ComboCounter(skin));
anchored('builtin:keys.skin', ({ skin }) => new SkinKeyOverlay(skin));
anchored('builtin:skip.skin', ({ skin }) => new SkipButton(skin));
anchored('builtin:countdown.classic', () => new Countdown());
inBox('builtin:keys.classic', (c, o) => new KeyOverlay(c.colours, { counts: o.counts === true }));
inBox(
  'builtin:hitError.classic',
  (c, o) => new HitErrorBar(c.colours, c.hitWindows, { ur: o.ur === true }),
);
inBox('builtin:judgements.classic', (c) => new JudgementCounts(c.colours));
inBox('builtin:score.classic', (c, _o, size) => new WidgetScore(size, c.colours));
inBox('builtin:accuracy.classic', (c, _o, size) => new WidgetAccuracy(size, c.colours));
inBox('builtin:combo.classic', (c) => new WidgetCombo(c.colours));
inBox('builtin:pp.classic', (c, o, size) => new PpWidget(size, c.colours, o.showFc === true));
inBox('builtin:stars.classic', (c, _o, size) => new StarsWidget(size, c.colours));
inBox('builtin:bpm.classic', (c, _o, size) => new BpmWidget(size, c.colours));
inBox('builtin:strainGraph.classic', (c, _o, size) => new StrainGraphWidget(size, c.colours));
inBox(
  'builtin:leaderboard.classic',
  (c, o, size) => new LeaderboardWidget(size, c.colours, Number(o.rows)),
);
inBox('builtin:playerInfo.classic', (c, _o, size) => new PlayerInfoWidget(size, c.colours));
inBox('builtin:health.classic', (c, _o, size) => new HealthWidget(size, c.colours));
inBox('builtin:progress.classic', (c, _o, size) => new ProgressWidget(size, c.colours));

// The flat overlay styles, drawn from the theme.
function overlay(styleId: string, create: CreateBoxed, fallback?: LayoutRect): void {
  inBox(styleId, create, presetBox(styleId, fallback));
}
const n = (value: OptionValue | undefined): number => Number(value);
overlay('builtin:score.small', (c, o, size) => new ScoreSmall(c.theme, size, n(o.size)));
overlay('builtin:accuracy.small', (c, o, size) => new AccuracySmall(c.theme, size, n(o.size)));
overlay('builtin:combo.small', (c, o, size) => new ComboSmall(c.theme, size, n(o.size)));
overlay('builtin:combo.box', (c, o, size) => new ComboBox(c.theme, size, o.max === true));
overlay(
  'builtin:keys.trail',
  (c, o, size) =>
    new KeyTrail(c.theme, size, {
      speed: n(o.speed),
      colours: [optionColour(o.k1!, panelLook(c.theme)), optionColour(o.k2!, panelLook(c.theme))],
      fade: n(o.fade),
      counts: o.counts === true,
    }),
);
overlay(
  'builtin:hitError.ur',
  (c, o, size) => new UrBox(c.theme, size, c.hitWindows, o.counts === true),
);
overlay(
  'builtin:pp.plain',
  (c, o, size) =>
    new PpPlain(c.theme, size, {
      size: n(o.size),
      decimals: n(o.decimals),
      plate: o.plate === true,
    }),
);
overlay('builtin:pp.fc', (c, o, size) => new PpFc(c.theme, size, n(o.size), String(o.fcLabel)), {
  x: 1680,
  y: 130,
  width: 220,
  height: 72,
});
overlay('builtin:pp.box', (c, o, size) => new PpBox(c.theme, size, String(o.label), o.fc === true));
overlay('builtin:strainGraph.area', (c, o, size) => {
  const look = panelLook(c.theme);
  return new StrainArea(c.theme, size, {
    aim: optionColour(o.aim!, look),
    speed: optionColour(o.speed!, look),
    progress: o.progress === true,
  });
});
overlay(
  'builtin:leaderboard.compact',
  (c, o, size) =>
    new CompactBoard(c.theme, size, n(o.rows), optionColour(o.highlight!, panelLook(c.theme))),
  { x: 24, y: 290, width: 300, height: 230 },
);
overlay(
  'builtin:leaderboard.avatar',
  (c, o, size) =>
    new AvatarBoard(c.theme, size, {
      rows: n(o.rows),
      avatar: o.avatar === true,
      stats: o.stats === true,
      footer: o.footer === true,
    }),
);
overlay(
  'builtin:leaderboard.card',
  (c, o, size) =>
    new CardBoard(c.theme, size, {
      rows: n(o.rows),
      stagger: n(o.stagger),
      fill: optionColour(o.fill!, panelLook(c.theme)),
    }),
  { x: 24, y: 290, width: 420, height: 420 },
);
overlay(
  'builtin:mapInfo.broadcast',
  (c, o, size) =>
    new MapInfoBar(c.theme, size, { corners: o.corners === true, player: o.player === true }),
);

/** Core's styles the renderer draws: what an element's style is resolved against. */
const DRAWN_STYLES = createStyleRegistry(
  BUILTIN_STYLES.styles.filter((style) => STYLES.has(style.id)),
);

/**
 * The ids of the styles drawn, in core's order.
 *
 * @internal The tests check it against core's element styles.
 */
export const HUD_STYLE_IDS: readonly string[] = DRAWN_STYLES.styles.map((style) => style.id);

/** An element's style as the renderer draws it. */
export interface ResolvedHudStyle {
  readonly id: string;
  readonly style: HudStyle;
  /** The style's options, every one given (the defaults when the element's style fell back). */
  readonly options: OptionValues;
  /** Why the element is drawn in another style than its own; null when it is not. */
  readonly warning: StyleWarning | null;
}

/**
 * The style `element` is drawn in (see the module's notes), or the warning that it is not
 * drawn at all.
 */
export function resolveHudStyle(
  element: Readonly<PlacedElement>,
): ResolvedHudStyle | { readonly warning: StyleWarning } {
  const { style, warning } = resolveStyle(DRAWN_STYLES, element.type, element.styleId);
  if (style === null) return { warning: warning! };
  const options = resolveOptions(style.options, warning === null ? element.options : {}).values;
  return { id: style.id, style: STYLES.get(style.id)!, options, warning };
}

/** The styles of `type` the renderer draws, in core's order: what the studio offers. */
export function drawnStylesOf(type: StyledType): StyleDefinition[] {
  return DRAWN_STYLES.stylesOf(type);
}

/**
 * Whether an element changing from the style `from` to `to` keeps its box: both place themselves,
 * or both are drawn in a box of the same natural size. Otherwise the drawing would be stretched to
 * a box made for another shape (a key overlay's narrow column holding a wide trail), so the
 * element goes back to the new style's own box.
 */
export function stylesShareBox(from: string, to: string): boolean {
  const a = STYLES.get(from);
  const b = STYLES.get(to);
  if (a === undefined || b === undefined || a.placement !== b.placement) return false;
  if (a.placement === 'anchored' || b.placement === 'anchored') return true;
  return a.defaultBox.width === b.defaultBox.width && a.defaultBox.height === b.defaultBox.height;
}
