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
  BUILTIN_STYLES,
  createStyleRegistry,
  resolveOptions,
  resolveStyle,
} from '@ord/core';
import type {
  HitWindows,
  LayoutRect,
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
import { WidgetAccuracy, WidgetCombo, WidgetScore } from './widget-counters.ts';
import { HitErrorBar } from './widget-hit-error.ts';
import { BpmWidget, HealthWidget, PpWidget, ProgressWidget, StarsWidget } from './widget-info.ts';
import { JudgementCounts } from './widget-judgements.ts';
import { KeyOverlay } from './widget-keys.ts';
import { LeaderboardWidget } from './widget-leaderboard.ts';
import { PlayerInfoWidget } from './widget-player.ts';
import { StrainGraphWidget } from './widget-strain.ts';

/** What an element is made from: the skin, the play's hit windows, the theme's colours. */
export interface HudStyleContext {
  readonly skin: HudSkin;
  readonly hitWindows: Readonly<HitWindows>;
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

/** How the style `styleId` is placed; null for one the renderer does not draw. */
export function hudStylePlacement(styleId: string): HudStyle['placement'] | null {
  return STYLES.get(styleId)?.placement ?? null;
}
