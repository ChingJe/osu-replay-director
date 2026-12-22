/**
 * The HUD's style renderers: for each style of core's registry (`BUILTIN_STYLES`) the renderer
 * can draw, how to make an element in it. A style is drawn either in a box (style packs:
 * drawn at their natural size in reference pixels and scaled to the element's rectangle) or
 * where it places itself (the skin's elements and the countdown; see `placement.ts`).
 *
 * Adding a style is a module that draws it (a `HudElement`) and one line below; core lists the
 * style and its options. A look whose style the renderer does not draw (a layout preset made
 * by a newer version) is drawn in its type's default style with its default options, with
 * core's warning (`resolveStyle`); one whose type has no style drawn is left out, with a
 * warning too.
 */

import { keptBoardData } from '@ord/core';
import type { Texture } from 'pixi.js';
import {
  boxAfterStyleChange,
  boxInShape,
  BUILTIN_PACKS,
  BUILTIN_STYLES,
  createStyleRegistry,
  ELEMENT_TYPE_INFO,
  registryWithPacks,
  resolveStoredOptions,
  resolveStyle,
  shapeOfStyle,
} from '@ord/core';
import type {
  BoxOnStyleChange,
  ComponentTheme,
  FrameShape,
  HitWindows,
  LayoutRect,
  OptionValue,
  BoardRows,
  OptionValues,
  PlayerOverrides,
  StyleDefinition,
  StylePlace,
  StyleRegistry,
  StyledType,
  StyleWarning,
} from '@ord/core';
import type { ElementClipType, ElementLook } from '@ord/core/edit';
import type { AssetMedia } from '../media/asset-media.ts';
import { currentStyles, installedPacks } from '../pack/installed-packs.ts';
import { PackElement } from '../pack/pack-element.ts';
import type { PackSource } from '../pack/pack-resources.ts';
import { AccuracyCounter } from './accuracy.ts';
import { ComboCounter } from './combo.ts';
import { FittedMedia, videoSource } from './custom-picture.ts';
import type { PictureFit } from './custom-picture.ts';
import { Countdown } from './countdown.ts';
import type { HudElement, HudSkin } from './element.ts';
import { HealthBar } from './health.ts';
import { SongProgressPie } from './progress.ts';
import { ScoreCounter } from './score.ts';
import { SkinKeyOverlay } from './skin-keys.ts';
import { SkipButton } from './skip.ts';
import type { WidgetColours } from './widget.ts';

/**
 * What an element is made from: the skin, the play's hit windows, the theme and its colours as
 * the elements take them, and the pictures of the library.
 */
export interface HudStyleContext {
  readonly skin: HudSkin;
  readonly hitWindows: Readonly<HitWindows>;
  readonly theme: Readonly<ComponentTheme>;
  readonly colours: WidgetColours;
  readonly media: AssetMedia;
  /** The beatmap's background as loaded (a style pack may show it); null without one. */
  readonly background: () => Texture | null;
  /**
   * The player values the element shows in place of the data's: its clip's own. Given for each
   * element when it is made (the rest of the context is the video's); absent: the data's.
   */
  readonly player?: Readonly<PlayerOverrides> | undefined;
  /** The rows the element changed (a leaderboard only): part of the board it draws. */
  readonly rows?: Readonly<BoardRows> | undefined;
  /** The key of the clip's look, under which its framed pictures are listed (see `framed-sites.ts`). */
  readonly siteKey?: string | undefined;
  /** The skin whose mod icons the element draws; absent: text badges. */
  readonly skinId?: string | undefined;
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
      /** The shape of the videos it is made for, in whose frame `defaultBox` is. */
      readonly shape: FrameShape;
      readonly create: CreateBoxed;
    }
  | {
      readonly placement: 'fill';
      readonly defaultBox: Readonly<LayoutRect>;
      readonly shape: FrameShape;
      readonly create: (context: HudStyleContext, options: OptionValues) => FillingElement;
    }
  | { readonly placement: 'anchored'; readonly create: CreateElement };

const STYLES = new Map<string, HudStyle>();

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
// The styles that are style packs of the application (the cards of the scenes are drawn by the
// scene views).
for (const { manifest } of BUILTIN_PACKS) {
  if (manifest.scene === undefined)
    STYLES.set(manifest.id, packHudStyle({ sha256: null, manifest }));
}

/** A box of the reference frame. */
function box(x: number, y: number, width: number, height: number): Readonly<LayoutRect> {
  return Object.freeze({ x, y, width, height });
}

/** Where an element the user adds goes when it is added, and when its rectangle is lost. */
export const ADDED_ELEMENT_BOX: Readonly<LayoutRect> = box(760, 440, 400, 200);

function filling(
  styleId: string,
  create: (context: HudStyleContext, options: OptionValues) => FillingElement,
): void {
  STYLES.set(styleId, {
    placement: 'fill',
    defaultBox: ADDED_ELEMENT_BOX,
    shape: 'horizontal',
    create,
  });
}

/** A number option's value. */
const numberOption = (value: OptionValue | undefined): number => Number(value);

const pictureFit = (value: OptionValue | undefined): PictureFit =>
  value === 'cover' || value === 'fill' ? value : 'contain';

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
function packHudStyle(pack: Readonly<PackSource>): HudStyle {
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
      player: c.player,
      rows: c.rows,
      siteKey: c.siteKey,
      skinId: c.skinId,
    });
  const shape = shapeOfStyle(manifest);
  return manifest.box.resize === 'fill'
    ? { placement: 'fill', defaultBox, shape, create: make }
    : { placement: 'box', defaultBox, shape, create: make };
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
  return STYLES.get(id) ?? drawnWithPacks().styles.get(id);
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

/** What choosing the style a clip is drawn in reads of its look: the theme only colours it. */
type HudStyleLook = Pick<ElementLook, 'type' | 'styleId' | 'options'>;

/**
 * The style `look` is drawn in (see the module's notes), or the warning that it is not
 * drawn at all.
 */
export function resolveHudStyle(
  look: Readonly<HudStyleLook>,
): ResolvedHudStyle | { readonly warning: StyleWarning } {
  const { style, warning } = resolveStyle(drawnWithPacks().drawn, look.type, look.styleId);
  if (style === null) return { warning: warning! };
  const options = resolveStoredOptions(
    style,
    warning === null ? look.options : keptBoardData(style, look.options),
  ).values;
  return { id: style.id, style: hudStyleOf(style.id)!, options, warning };
}

/**
 * Where `style` draws an element with no rectangle of its own, in a video of the shape `shape`:
 * its own box, or, in a video of the other shape than it is made for, that of `boxInShape`.
 */
export function ownBoxOf(
  style: Exclude<HudStyle, { placement: 'anchored' }>,
  shape: FrameShape,
): Readonly<LayoutRect> {
  return style.shape === shape
    ? style.defaultBox
    : boxInShape(style.defaultBox, style.shape, shape);
}

/**
 * The box `look` has in its style's own place and size (what a clip with no rectangle of its
 * own gets) in a video of the shape `shape`, without making the part; null for a style that places itself (the skin's), whose
 * box depends on the skin, or one that is not drawn.
 */
export function styleDefaultBox(
  look: Readonly<HudStyleLook>,
  shape: FrameShape,
): LayoutRect | null {
  const resolved = resolveHudStyle(look);
  if (!('style' in resolved) || resolved.style.placement === 'anchored') return null;
  return { ...ownBoxOf(resolved.style, shape) };
}

/** The styles of `type` the renderer draws, in core's order: what the studio offers. */
export function drawnStylesOf(type: StyledType): StyleDefinition[] {
  return drawnWithPacks().drawn.stylesOf(type);
}

/** How the style `id` is placed and how large its own box is, as an element's box follows it; undefined for a style not drawn. */
export function stylePlaceOf(id: string): StylePlace | undefined {
  return hudStyleOf(id);
}

/** What an element's box becomes when its style changes (see `boxAfterStyleChange`). */
export function boxOnStyleChange(from: string, to: string): BoxOnStyleChange {
  return boxAfterStyleChange(hudStyleOf(from), hudStyleOf(to));
}

/**
 * Whether a box of an element of `type` in the style `styleId` keeps its proportions when it is
 * sized: a style that places itself (the skin's) is scaled by its height, and a type the editor
 * sizes uniformly is drawn in the smaller of the two ratios.
 */
export function sizeKeepsAspect(type: ElementClipType, styleId: string): boolean {
  return (
    ELEMENT_TYPE_INFO[type].sizing === 'uniform' || hudStyleOf(styleId)?.placement === 'anchored'
  );
}
