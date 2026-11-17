/**
 * The HUD's style renderers: for each style of core's registry (`BUILTIN_STYLES`) the renderer
 * can draw, how to make an element in it. A style is drawn either in a box (the application's
 * widgets: drawn at their natural size in reference pixels and scaled to the element's
 * rectangle) or where it places itself (the skin's elements and the countdown; see
 * `placement.ts`).
 *
 * Adding a style is a module that draws it (a `HudElement`) and one line below; core lists the
 * style and its options. An element whose style the renderer does not draw (a layout preset made by a
 * newer version, a style not implemented yet) is drawn in its type's default style with its
 * default options, with core's warning (`resolveStyle`); one whose type has no style drawn is
 * left out, with a warning too.
 */

import type { Texture } from 'pixi.js';
import {
  BUILTIN_ELEMENTS,
  BUILTIN_PACKS,
  BUILTIN_STYLES,
  createStyleRegistry,
  registryWithPacks,
  resolveOptions,
  resolveStyle,
} from '@ord/core';
import type {
  ComponentTheme,
  HitWindows,
  InstalledStylePack,
  LayoutRect,
  OptionValue,
  OptionValues,
  PlacedElement,
  StyleDefinition,
  StyleRegistry,
  StyledType,
  StyleWarning,
} from '@ord/core';
import type { AssetMedia } from '../media/asset-media.ts';
import { currentStyles, installedPacks } from './installed-packs.ts';
import { PackElement } from './pack-element.ts';
import { AccuracyCounter } from './accuracy.ts';
import { ComboCounter } from './combo.ts';
import { CustomLogo } from './custom-logo.ts';
import { FittedMedia, pictureSource, videoSource } from './custom-picture.ts';
import type { PictureFit } from './custom-picture.ts';
import { CustomText } from './custom-text.ts';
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
import { GameHitError } from './widget-hit-error-game.ts';
import { BpmWidget, HealthWidget, PpWidget, ProgressWidget, StarsWidget } from './widget-info.ts';
import { JudgementCounts } from './widget-judgements.ts';
import { KeyOverlay } from './widget-keys.ts';
import { LeaderboardWidget } from './widget-leaderboard.ts';
import { PlayerInfoWidget } from './widget-player.ts';
import { StrainGraphWidget } from './widget-strain.ts';

/**
 * What an element is made from: the skin, the play's hit windows, the theme and its colours as
 * the first widgets take them, and the pictures of the library.
 */
export interface HudStyleContext {
  readonly skin: HudSkin;
  readonly hitWindows: Readonly<HitWindows>;
  readonly theme: Readonly<ComponentTheme>;
  readonly colours: WidgetColours;
  readonly media: AssetMedia;
  /** The beatmap's background as loaded (a style pack may show it); null without one. */
  readonly background: () => Texture | null;
}

/** An element that draws itself into its box at the box's size (see `HudStyle`). */
export interface FillingElement extends HudElement {
  /** Lays it out in a box of `width`×`height` reference pixels. */
  resize(width: number, height: number): void;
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
 * `defaultBox` when the element has none; `fill`, into the rectangle at its size (the text and
 * pictures the user adds, which must not be stretched with their box); `anchored`, where it
 * places itself.
 */
export type HudStyle =
  | {
      readonly placement: 'box';
      readonly defaultBox: Readonly<LayoutRect>;
      readonly create: CreateBoxed;
    }
  | {
      readonly placement: 'fill';
      readonly defaultBox: Readonly<LayoutRect>;
      readonly create: (context: HudStyleContext, options: OptionValues) => FillingElement;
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

/** TEMPORARY: the drawing modules the packs replace, kept to compare the two. */
const NATIVE = new Map<string, HudStyle>();
const nativeOn = (): boolean =>
  (globalThis as { __ORD_NATIVE_STYLES__?: boolean }).__ORD_NATIVE_STYLES__ === true;

function nativeBox(styleId: string, create: CreateBoxed, defaultBox = builtinBox(styleId)): void {
  NATIVE.set(styleId, { placement: 'box', defaultBox, create });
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
nativeBox(
  'builtin:hitError.game',
  (c, o) => new GameHitError(c.colours, c.hitWindows, { ur: o.ur === true }),
);
nativeBox(
  'builtin:hitError.classic',
  (c, o) => new HitErrorBar(c.colours, c.hitWindows, { ur: o.ur === true }),
  box(760, 1018, 400, 44),
);
inBox('builtin:judgements.classic', (c) => new JudgementCounts(c.colours));
inBox('builtin:score.classic', (c, _o, size) => new WidgetScore(size, c.colours));
inBox('builtin:accuracy.classic', (c, _o, size) => new WidgetAccuracy(size, c.colours));
nativeBox('builtin:combo.classic', (c) => new WidgetCombo(c.colours));
inBox('builtin:pp.classic', (c, o, size) => new PpWidget(size, c.colours, o.showFc === true));
inBox('builtin:stars.classic', (c, _o, size) => new StarsWidget(size, c.colours));
inBox('builtin:bpm.classic', (c, _o, size) => new BpmWidget(size, c.colours));
inBox('builtin:strainGraph.classic', (c, _o, size) => new StrainGraphWidget(size, c.colours));
inBox(
  'builtin:leaderboard.classic',
  (c, o, size) => new LeaderboardWidget(size, c.colours, Number(o.rows)),
);
inBox(
  'builtin:playerInfo.classic',
  (c, _o, size) => new PlayerInfoWidget(size, c.colours, c.media),
);
nativeBox('builtin:health.classic', (c, _o, size) => new HealthWidget(size, c.colours));
inBox('builtin:progress.classic', (c, _o, size) => new ProgressWidget(size, c.colours));

// The styles that are style packs of the application.
for (const { manifest, needs } of BUILTIN_PACKS) {
  STYLES.set(manifest.id, packHudStyle({ sha256: manifest.id, manifest, needs: [...needs] }));
}

/** A box of the reference frame. */
function box(x: number, y: number, width: number, height: number): Readonly<LayoutRect> {
  return Object.freeze({ x, y, width, height });
}

/** A number option's value. */
const numberOption = (value: OptionValue | undefined): number => Number(value);

/** A colour option's value in the theme of `context`. */
const colourOption = (context: HudStyleContext, value: OptionValue | undefined): number =>
  optionColour(value ?? 'text', panelLook(context.theme));

// The flat overlay styles, drawn from the theme. Each box is the style's own: its natural size
// (what stored layouts are scaled from, so it must not change) at the place the built-in
// presets put it.
inBox(
  'builtin:score.small',
  (c, o, size) => new ScoreSmall(c.theme, size, numberOption(o.size)),
  box(1676, 22, 220, 34),
);
inBox(
  'builtin:accuracy.small',
  (c, o, size) => new AccuracySmall(c.theme, size, numberOption(o.size)),
  box(1716, 62, 180, 30),
);
nativeBox(
  'builtin:combo.small',
  (c, o, size) => new ComboSmall(c.theme, size, numberOption(o.size)),
  box(28, 1020, 160, 34),
);
inBox(
  'builtin:combo.box',
  (c, o, size) => new ComboBox(c.theme, size, o.max === true),
  box(580, 996, 220, 64),
);
inBox(
  'builtin:keys.trail',
  (c, o, size) =>
    new KeyTrail(c.theme, size, {
      speed: numberOption(o.speed),
      colours: [colourOption(c, o.k1), colourOption(c, o.k2)],
      fade: numberOption(o.fade),
      counts: o.counts === true,
    }),
  box(1540, 400, 360, 96),
);
nativeBox(
  'builtin:hitError.ur',
  (c, o, size) => new UrBox(c.theme, size, c.hitWindows, o.counts === true),
  box(820, 972, 280, 92),
);
inBox(
  'builtin:pp.plain',
  (c, o, size) =>
    new PpPlain(c.theme, size, {
      size: numberOption(o.size),
      decimals: numberOption(o.decimals),
      plate: o.plate === true,
    }),
  box(1736, 136, 170, 52),
);
inBox(
  'builtin:pp.fc',
  (c, o, size) => new PpFc(c.theme, size, numberOption(o.size), String(o.fcLabel)),
  box(1680, 130, 220, 72),
);
inBox(
  'builtin:pp.box',
  (c, o, size) => new PpBox(c.theme, size, String(o.label), o.fc === true),
  box(1120, 996, 220, 64),
);
inBox(
  'builtin:strainGraph.area',
  (c, o, size) =>
    new StrainArea(c.theme, size, {
      aim: colourOption(c, o.aim),
      speed: colourOption(c, o.speed),
      progress: o.progress === true,
    }),
  box(14, 180, 320, 200),
);
inBox(
  'builtin:leaderboard.compact',
  (c, o, size) =>
    new CompactBoard(c.theme, size, numberOption(o.rows), colourOption(c, o.highlight)),
  box(24, 290, 300, 230),
);
inBox(
  'builtin:leaderboard.avatar',
  (c, o, size) =>
    new AvatarBoard(
      c.theme,
      size,
      {
        rows: numberOption(o.rows),
        avatar: o.avatar === true,
        stats: o.stats === true,
        footer: o.footer === true,
      },
      c.media,
    ),
  box(6, 396, 340, 440),
);
inBox(
  'builtin:leaderboard.card',
  (c, o, size) =>
    new CardBoard(c.theme, size, {
      rows: numberOption(o.rows),
      stagger: numberOption(o.stagger),
      fill: colourOption(c, o.fill),
    }),
  box(24, 290, 420, 420),
);
inBox(
  'builtin:mapInfo.broadcast',
  (c, o, size) =>
    new MapInfoBar(
      c.theme,
      size,
      { corners: o.corners === true, player: o.player === true },
      c.media,
    ),
  box(460, 0, 1000, 120),
);

/** Where an element the user adds goes when it is added, and when its rectangle is lost. */
export const ADDED_ELEMENT_BOX: Readonly<LayoutRect> = box(760, 440, 400, 200);

function filling(
  styleId: string,
  create: (context: HudStyleContext, options: OptionValues) => FillingElement,
): void {
  STYLES.set(styleId, { placement: 'fill', defaultBox: ADDED_ELEMENT_BOX, create });
}

const pictureFit = (value: OptionValue | undefined): PictureFit =>
  value === 'cover' || value === 'stretch' ? value : 'contain';

filling('builtin:text.plain', (c, o) => new CustomText(c.theme, o));
filling(
  'builtin:image.plain',
  (c, o) => new FittedMedia(c.colours, pictureSource(c.media, String(o.file)), pictureFit(o.fit)),
);
filling('builtin:logo.ring', (c, o) => new CustomLogo(c.theme, o, 'ring'));
filling('builtin:logo.badge', (c, o) => new CustomLogo(c.theme, o, 'badge'));
filling(
  'builtin:logo.picture',
  (c, o) => new FittedMedia(c.colours, pictureSource(c.media, String(o.file)), 'contain'),
);
filling(
  'builtin:video.plain',
  (c, o) =>
    new FittedMedia(
      c.colours,
      videoSource(c.media, String(o.file), o.loop === true),
      pictureFit(o.fit),
      numberOption(o.dim) / 100,
    ),
);

/** Core's styles the renderer draws: what an element's style is resolved against. */
const DRAWN_BUILTIN = createStyleRegistry(
  BUILTIN_STYLES.styles.filter((style) => STYLES.has(style.id)),
);

/**
 * The styles of the installed packs: each is drawn by a `PackElement`, in a box of the pack's
 * natural size or filling the element's, as its `box.resize` says. Made again when the packs
 * change.
 */
let packRegistry: {
  source: StyleRegistry;
  drawn: StyleRegistry;
  styles: Map<string, HudStyle>;
} | null = null;

/** How a pack is drawn: in a box of its natural size, or filling the element's rectangle. */
function packHudStyle(pack: Readonly<InstalledStylePack>): HudStyle {
  const { manifest } = pack;
  const defaultBox = {
    x: manifest.place.x,
    y: manifest.place.y,
    width: manifest.box.width,
    height: manifest.box.height,
  };
  const make = (c: HudStyleContext, options: OptionValues): PackElement =>
    new PackElement({
      pack,
      options,
      theme: c.theme,
      hitWindows: c.hitWindows,
      media: c.media,
      background: c.background,
    });
  return manifest.box.resize === 'fill'
    ? { placement: 'fill', defaultBox, create: make }
    : { placement: 'box', defaultBox, create: make };
}

function drawnWithPacks(): { drawn: StyleRegistry; styles: Map<string, HudStyle> } {
  const source = currentStyles();
  if (packRegistry?.source === source) return packRegistry;
  const styles = new Map<string, HudStyle>();
  for (const pack of installedPacks()) styles.set(pack.manifest.id, packHudStyle(pack));
  const drawn = registryWithPacks(
    DRAWN_BUILTIN,
    source.styles.filter((style) => styles.has(style.id)),
  );
  packRegistry = { source, drawn, styles };
  return packRegistry;
}

/** The style `id` as the renderer draws it, whether built in or a pack's. */
function hudStyleOf(id: string): HudStyle | undefined {
  return (
    (nativeOn() ? NATIVE.get(id) : undefined) ?? STYLES.get(id) ?? drawnWithPacks().styles.get(id)
  );
}

/**
 * The ids of the styles drawn, in core's order.
 *
 * @internal The tests check it against core's element styles.
 */
export const HUD_STYLE_IDS: readonly string[] = DRAWN_BUILTIN.styles.map((style) => style.id);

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
  const { style, warning } = resolveStyle(drawnWithPacks().drawn, element.type, element.styleId);
  if (style === null) return { warning: warning! };
  const options = resolveOptions(style.options, warning === null ? element.options : {}).values;
  return { id: style.id, style: hudStyleOf(style.id)!, options, warning };
}

/**
 * The box `element` has in its style's own place and size (what a clip with no rectangle of its
 * own gets), without making the element; null for a style that places itself (the skin's), whose
 * box depends on the skin, or one that is not drawn.
 */
export function styleDefaultBox(element: Readonly<PlacedElement>): LayoutRect | null {
  const resolved = resolveHudStyle(element);
  if (!('style' in resolved) || resolved.style.placement === 'anchored') return null;
  return { ...resolved.style.defaultBox };
}

/** The styles of `type` the renderer draws, in core's order: what the studio offers. */
export function drawnStylesOf(type: StyledType): StyleDefinition[] {
  return drawnWithPacks().drawn.stylesOf(type);
}

/**
 * What an element's box becomes when its style changes from `from` to `to`:
 * - `keep`: both place themselves, both fill their box, or both are drawn in a box of the same
 *   natural size;
 * - the new style's natural size, when both are drawn in boxes of different sizes (a key
 *   overlay's narrow column would squash a wide trail), the element staying where it is;
 * - `own`: the new style's own place, between a style that places itself and one in a box.
 */
export function boxOnStyleChange(
  from: string,
  to: string,
): 'keep' | 'own' | { readonly width: number; readonly height: number } {
  const a = hudStyleOf(from);
  const b = hudStyleOf(to);
  if (a === undefined || b === undefined || a.placement !== b.placement) return 'own';
  if (a.placement !== 'box' || b.placement !== 'box') return 'keep';
  const { width, height } = b.defaultBox;
  return a.defaultBox.width === width && a.defaultBox.height === height
    ? 'keep'
    : { width, height };
}
