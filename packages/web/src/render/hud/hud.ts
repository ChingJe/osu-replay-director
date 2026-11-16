/**
 * The HUD: every element of the video's layout that shows in the gameplay (but the playfield,
 * which the renderer draws), or in another scene of the video (see `Hud`), each drawn in its style (`hud-styles.ts`) and placed by the layout
 * (`placement.ts`): moved and scaled to its rectangle, turned, made translucent, stacked in the
 * layout's order (elements before the playfield go behind it, `below`), shown or hidden. The default layout is the HUD as it always was: the
 * skin's score, accuracy, song progress pie, health bar, combo and keys where the skin puts
 * them, the skip button and the countdown, then the application's widgets in their boxes.
 *
 * As in stable, the song progress pie's fill is behind the skin's health bar and its border and
 * dot in front (a skin's full-window `scorebar-bg` frames the score and the pie; stable footage
 * with XooMoon shows the dot over an opaque part of `scorebar-bg`, the fill only where that is
 * translucent): an element with an underlay has the underlay at its place in the order and the
 * rest just in front of the next skin health bar.
 */

import { Container } from 'pixi.js';
import { CLASSIC_THEME, ELEMENT_TYPE_INFO, defaultLayout, referenceScale } from '@ord/core';
import type {
  HitWindows,
  LayoutRect,
  PlacedElement,
  SkinIni,
  StyleWarning,
  VideoScene,
} from '@ord/core';
import type { Layout } from '../layout.ts';
import type { SkinTextures } from '../skin-textures.ts';
import { placedBox } from '../../geometry/affine.ts';
import type { ElementClock, ElementShown, ElementsShown, HudState, VideoLook } from '../types.ts';
import type { FrameLayout, HudElement } from './element.ts';
import { windowAssetMedia } from '../media/asset-media.ts';
import { resolveHudStyle } from './hud-styles.ts';
import type { FillingElement, HudStyle } from './hud-styles.ts';
import { IDENTITY_PLACEMENT, placeAnchored, placeInBox } from './placement.ts';
import type { Placement } from './placement.ts';
import { CustomText } from './custom-text.ts';
import { widgetColours } from './widget.ts';

/** An element as the HUD draws it now (`Hud.drawn`). */
export interface DrawnElement {
  readonly id: string;
  readonly visible: boolean;
  readonly box: LayoutRect;
  readonly rotation: number;
  readonly opacity: number;
}

/** The default layout in the classic theme: the HUD as it was before layouts. */
export function defaultVideoLook(): VideoLook {
  return { layout: defaultLayout(), theme: CLASSIC_THEME };
}

/** A style warning for the user (and the log). */
export function describeStyleWarning(warning: Readonly<StyleWarning>): string {
  const instead = warning.fallback === null ? 'left out' : `drawn as ${warning.fallback}`;
  return `The ${warning.type} style ${warning.styleId} is not drawn: ${instead}.`;
}

/**
 * What a clip of the time line shows of `placed` (undefined: no clip is there, so it hides): the
 * layout's box turned into where the clip puts it (its own box, if it has one), by the same map
 * the export draws the part with, which for a box is a centre moved, a size scaled and a turn.
 */
function shownOf(
  placed: Readonly<PlacedPart>,
  clip: ElementShown | undefined,
  frame: Layout,
): Shown {
  const own = placed.element;
  const base = boxOf(placed, own, frame);
  if (clip === undefined) {
    return { visible: false, rect: base, rotation: own.rotation, opacity: own.opacity };
  }
  const moved = placedBox(clip.placement.rect ?? base, clip.placement);
  return {
    visible: clip.opacity > 0,
    rect: moved.rect,
    rotation: moved.rotation,
    opacity: clip.opacity,
  };
}

/** Whether `a` and `b` show an element the same (compared number by number, once per frame). */
function sameShown(a: Readonly<Shown> | null, b: Readonly<Shown> | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.visible === b.visible &&
    a.rotation === b.rotation &&
    a.opacity === b.opacity &&
    a.rect.x === b.rect.x &&
    a.rect.y === b.rect.y &&
    a.rect.width === b.rect.width &&
    a.rect.height === b.rect.height
  );
}

/** The box `element` is drawn in (see `Hud.boxes`). */
function boxOf(
  { part, style }: Readonly<PlacedPart>,
  element: Readonly<PlacedElement>,
  frame: Layout,
): LayoutRect {
  if (style.placement !== 'anchored') {
    const rect = element.rect ?? style.defaultBox;
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }
  const perReference = referenceScale(frame.height);
  const box = part.naturalBox!(frame);
  const perSkinPixel = frame.skinScale / perReference;
  const natural = {
    x: box.x * perSkinPixel,
    y: box.y * perSkinPixel,
    width: box.width * perSkinPixel,
    height: box.height * perSkinPixel,
  };
  const rect = element.rect;
  if (rect === null) return natural;
  // The part keeps its proportions: its height is the rectangle's, its width follows, and the
  // point it is aligned by stays at the same point of the rectangle.
  const ratio = natural.height > 0 ? rect.height / natural.height : 1;
  const width = natural.width * ratio;
  return {
    x: rect.x + box.alignX * (rect.width - width),
    y: rect.y,
    width,
    height: rect.height,
  };
}

/** The style whose element the front of an underlaid element goes in front of. */
const SKIN_HEALTH_STYLE = 'builtin:health.skin';

/** An element of the layout as the HUD draws it. */
interface PlacedPart {
  /** The layout's element; replaced by `retarget` when only the placement changed. */
  element: Readonly<PlacedElement>;
  readonly part: HudElement;
  readonly style: HudStyle;
  /** What holds the part's display (and its underlay); the placement is theirs. */
  readonly holders: readonly Container[];
  /** What the time line shows of it now, which the element's own place, turn, opacity and visibility give way to; null without. */
  shown: Shown | null;
  /** Where its clip is in the element's file now (see `ElementShown.clock`); null where the video's own time stands. */
  fileClock: number | null;
  /** Whether the part was last told to show. */
  visible: boolean;
}

/** An element as the time line shows it: where (the box before the turn), how turned and opaque. */
interface Shown {
  readonly visible: boolean;
  readonly rect: LayoutRect;
  readonly rotation: number;
  readonly opacity: number;
}

/** An element's place, turn and opacity as the time line shows it, or the layout's when it does not. */
function effective(placed: Readonly<PlacedPart>): Readonly<PlacedElement> {
  const { element, shown } = placed;
  if (shown === null) return element;
  return {
    ...element,
    rect: shown.rect,
    rotation: shown.rotation,
    opacity: shown.opacity,
    visible: shown.visible,
  };
}

/**
 * What decides which parts the HUD makes, how they look and how they are stacked: everything of
 * the look but the elements' places, turns and opacity, which `layout` applies to the parts as
 * they are, and the time line's spans, which `update` reads.
 */
function structureOf(look: Readonly<VideoLook>, scene: VideoScene): string {
  const elements = look.layout.elements.map((element) => [
    element.id,
    element.type,
    element.styleId,
    element.options,
    element.visible,
    element.scenes.includes(scene),
  ]);
  return JSON.stringify([elements, look.theme]);
}

/** A front waiting for the next skin health bar, and the holder it follows without one. */
interface WaitingFront {
  readonly front: Container;
  readonly after: Container;
  readonly stack: Container[];
}

/**
 * The elements of the layout that show in one scene of the video: the gameplay (the HUD over and
 * under the playfield), or another scene, whose elements are drawn over the scene's own card in
 * the layout's order (the user's text and pictures, the results' pp and leaderboard). The other
 * scenes take only elements drawn in a box: an element that places itself where the skin puts it
 * belongs to the gameplay.
 */
export class Hud {
  /** The elements in front of the playfield (all of them in another scene). */
  readonly container = new Container();
  /** The elements behind the playfield (before it in the layout's order). */
  readonly below = new Container();
  /** The elements drawn in another style than their own, or not drawn at all. */
  readonly warnings: readonly StyleWarning[];
  private readonly parts: readonly PlacedPart[];
  private readonly structure: string;
  private readonly scene: VideoScene;
  /** The look's element clock (replaced by `retarget`); null without one. */
  private clock: ElementClock | null;
  /** What the time line shows of each element at a beatmap time (replaced by `retarget`); null without. */
  private timeline: ElementsShown | null;
  /** Where the parts were last laid out; null before the first `layout`. */
  private frameLayout: FrameLayout | null = null;

  constructor(
    textures: SkinTextures,
    ini: SkinIni,
    hitWindows: Readonly<HitWindows>,
    look: Readonly<VideoLook> = defaultVideoLook(),
    scene: VideoScene = 'gameplay',
  ) {
    this.scene = scene;
    this.structure = structureOf(look, scene);
    this.clock = look.clock ?? null;
    this.timeline = look.shown ?? null;
    const context = {
      skin: { textures, ini },
      hitWindows,
      theme: look.theme,
      colours: widgetColours(look.theme),
      media: look.media ?? windowAssetMedia(),
    };
    const warnings: StyleWarning[] = [];
    const parts: PlacedPart[] = [];
    const below: Container[] = [];
    const front: Container[] = [];
    // A scene has no playfield: every element is in front of its card.
    let stack = scene === 'gameplay' ? below : front;
    let waiting: WaitingFront[] = [];
    for (const element of look.layout.elements) {
      if (element.type === 'playfield') {
        stack = front;
        continue;
      }
      if (!element.scenes.includes(scene)) continue;
      const resolved = resolveHudStyle(element);
      if (resolved.warning !== null) warnings.push(resolved.warning);
      if (!('style' in resolved)) continue;
      const { style, options } = resolved;
      if (scene !== 'gameplay' && style.placement === 'anchored') continue;
      const part =
        style.placement === 'box'
          ? style.create(context, options, style.defaultBox)
          : style.create(context, options);
      if (style.placement === 'fill') {
        const rect = element.rect ?? style.defaultBox;
        (part as FillingElement).resize(rect.width, rect.height);
      }
      part.setVisible(element.visible);
      const holder = new Container();
      holder.addChild(part.display);
      const holders = [holder];
      if (part.underlay !== undefined) {
        const under = new Container();
        under.addChild(part.underlay);
        holders.unshift(under);
        stack.push(under);
        waiting.push({ front: holder, after: under, stack });
      } else {
        stack.push(holder);
        if (resolved.id === SKIN_HEALTH_STYLE) {
          stack.push(...waiting.map((entry) => entry.front));
          waiting = [];
        }
      }
      parts.push({
        element,
        part,
        style,
        holders,
        shown: null,
        fileClock: null,
        visible: element.visible,
      });
    }
    for (const entry of waiting) {
      entry.stack.splice(entry.stack.indexOf(entry.after) + 1, 0, entry.front);
    }
    if (below.length > 0) this.below.addChild(...below);
    if (front.length > 0) this.container.addChild(...front);
    for (const warning of warnings) console.warn(describeStyleWarning(warning));
    this.warnings = warnings;
    this.parts = parts;
  }

  /**
   * Takes the places, turns and opacity of `look`'s elements (and its clock) when it differs from
   * the HUD's own look in nothing else (an element moved, resized or turned in the editor, a clip
   * trimmed), so
   * that the parts are kept; returns whether it did. `layout` then applies the places; the spans
   * apply from the next `update`.
   */
  retarget(look: Readonly<VideoLook>): boolean {
    if (structureOf(look, this.scene) !== this.structure) return false;
    this.clock = look.clock ?? null;
    this.timeline = look.shown ?? null;
    const byId = new Map(look.layout.elements.map((element) => [element.id, element]));
    for (const placed of this.parts) {
      placed.element = byId.get(placed.element.id)!;
      // Worked out again by the next `update`.
      placed.shown = null;
    }
    return true;
  }

  /**
   * The box of each element drawn, in reference pixels before it is turned: its rectangle, or
   * for one without, where its style draws it (a widget's default box, the skin's place). A skin
   * element's box is the one it draws in, whose width follows the skin. These are the layout's:
   * what the time line moves an element to does not change them (the studio works out its
   * clips' places from them).
   */
  boxes(frame: Layout): Map<string, LayoutRect> {
    const boxes = new Map<string, LayoutRect>();
    for (const placed of this.parts)
      boxes.set(placed.element.id, boxOf(placed, placed.element, frame));
    return boxes;
  }

  /**
   * What each element is drawn as now: its box (as `boxes`, but where the time line puts it),
   * whether it shows, its turn (degrees) and its opacity.
   */
  drawn(frame: Layout): DrawnElement[] {
    return this.parts.map((placed) => {
      const element = effective(placed);
      return {
        id: element.id,
        visible: element.visible,
        box: boxOf(placed, element, frame),
        rotation: element.rotation,
        opacity: element.opacity,
      };
    });
  }

  /**
   * The lines of the text element `id` as drawn, in its own coordinates (see
   * `CustomText.lineBoxes`); null for an element that is no text, or not drawn.
   */
  textLines(id: string): LayoutRect[] | null {
    const placed = this.parts.find((entry) => entry.element.id === id);
    return placed?.part instanceof CustomText ? placed.part.lineBoxes() : null;
  }

  /** Places every element in the output frame. */
  layout(frame: FrameLayout): void {
    this.frameLayout = frame;
    for (const placed of this.parts) this.place(placed, frame);
  }

  /** Places one element (as the layout or the time line has it) and shows or hides it. */
  private place(placed: PlacedPart, frame: FrameLayout): void {
    const element = effective(placed);
    if (placed.style.placement === 'fill') {
      const rect = element.rect ?? placed.style.defaultBox;
      (placed.part as FillingElement).resize(rect.width, rect.height);
    }
    const placement = this.placement(placed, element, frame);
    placed.part.layout({
      frame: frame.frame,
      resolution: frame.resolution * placement.contentScale,
    });
    if (placed.visible !== element.visible) {
      placed.visible = element.visible;
      placed.part.setVisible(element.visible);
    }
    for (const holder of placed.holders) {
      holder.position.set(placement.x, placement.y);
      holder.pivot.set(placement.pivotX, placement.pivotY);
      holder.scale.set(placement.scaleX, placement.scaleY);
      holder.rotation = placement.rotation;
      holder.alpha = element.opacity;
    }
  }

  private placement(
    { part, style }: PlacedPart,
    element: Readonly<PlacedElement>,
    { frame }: FrameLayout,
  ): Placement {
    const { width: frameWidth, height: frameHeight } = frame;
    const { anchor, rotation } = element;
    if (style.placement === 'box') {
      const rect = element.rect ?? style.defaultBox;
      const uniform = ELEMENT_TYPE_INFO[element.type].sizing === 'uniform';
      const input = { frameWidth, frameHeight, rect, anchor, rotation };
      return placeInBox(input, style.defaultBox, uniform);
    }
    if (style.placement === 'fill') {
      // Drawn at the rectangle's own size: placed as a box at its natural size.
      const rect = element.rect ?? style.defaultBox;
      return placeInBox({ frameWidth, frameHeight, rect, anchor, rotation }, rect, false);
    }
    if (element.rect === null && rotation === 0) return IDENTITY_PLACEMENT;
    const box = part.naturalBox!(frame);
    // Without a rectangle: where the skin puts it in this frame, in reference pixels from the
    // frame's left edge (to be turned about), so placed by the left edge to come back to it.
    const perSkinPixel = frame.skinScale / referenceScale(frameHeight);
    const rect = element.rect ?? {
      x: box.x * perSkinPixel,
      y: box.y * perSkinPixel,
      width: box.width * perSkinPixel,
      height: box.height * perSkinPixel,
    };
    const input = {
      frameWidth,
      frameHeight,
      rect,
      anchor: element.rect === null ? ('left' as const) : anchor,
      rotation,
    };
    return placeAnchored(input, box, frame.skinScale);
  }

  /** Shows the state at beatmap time `time`. */
  update(state: Readonly<HudState>, time: number): void {
    this.follow(time);
    const clocked = state.videoTime === undefined ? (this.clock?.(time) ?? null) : null;
    const timed = clocked === null ? state : { ...state, videoTime: clocked };
    for (const placed of this.parts) {
      // A picture or video plays its file from where its own clip starts.
      const { fileClock } = placed;
      placed.part.update(fileClock === null ? timed : { ...timed, videoTime: fileClock }, time);
    }
  }

  /**
   * Brings the elements to what the time line shows of them at beatmap time `time` (see
   * `VideoLook.shown`): one without a clip there hides, the others are placed as their clips
   * place them. An element is placed again only when what it shows changed. Crops are not drawn.
   */
  private follow(time: number): void {
    const frame = this.frameLayout;
    if (this.timeline === null || frame === null) return;
    const shown = this.timeline(time);
    for (const placed of this.parts) {
      placed.fileClock = shown?.get(placed.element.id)?.clock ?? null;
      const next =
        shown === null ? null : shownOf(placed, shown.get(placed.element.id), frame.frame);
      if (sameShown(next, placed.shown)) continue;
      placed.shown = next;
      this.place(placed, frame);
    }
  }

  /** Whether it draws no element at all. */
  get empty(): boolean {
    return this.parts.length === 0;
  }

  /** Shows or hides the whole HUD (the "hide UI" toggle), leaving each element's own setting. */
  setShown(shown: boolean): void {
    this.container.visible = shown;
    this.below.visible = shown;
  }

  /** Shows or hides the element `id` of the layout from now on. */
  setVisible(id: string, visible: boolean): void {
    for (const { element, part } of this.parts) if (element.id === id) part.setVisible(visible);
  }

  /** Forgets what happened in an earlier attempt (the combo pop in flight). */
  reset(): void {
    for (const { part } of this.parts) part.reset?.();
  }

  destroy(): void {
    for (const { part } of this.parts) part.destroy();
    this.container.destroy({ children: true });
    this.below.destroy({ children: true });
  }
}
