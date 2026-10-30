/**
 * The HUD: every element of the video's layout that shows in the gameplay (but the playfield,
 * which the renderer draws), or in another scene of the video (see `Hud`), each drawn in its style (`hud-styles.ts`) and placed by the layout
 * (`placement.ts`): moved and scaled to its rectangle, turned, made translucent, stacked in the
 * layout's order (elements before the playfield go behind it, `below`), shown or hidden, and
 * shown only in its spans of the time line. The default layout is the HUD as it always was: the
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
import type { ElementClock, HudState, VideoLook } from '../types.ts';
import type { FrameLayout, HudElement } from './element.ts';
import { gameplaySpans, sceneSpans, spanShows } from './gameplay-spans.ts';
import type { SpanShowing } from './gameplay-spans.ts';
import { windowAssetMedia } from '../media/asset-media.ts';
import { resolveHudStyle } from './hud-styles.ts';
import type { FillingElement, HudStyle } from './hud-styles.ts';
import { IDENTITY_PLACEMENT, placeAnchored, placeInBox } from './placement.ts';
import type { Placement } from './placement.ts';
import { widgetColours } from './widget.ts';

/** The default layout in the classic theme: the HUD as it was before layouts. */
export function defaultVideoLook(): VideoLook {
  return { layout: defaultLayout(), theme: CLASSIC_THEME };
}

/** A style warning for the user (and the log). */
export function describeStyleWarning(warning: Readonly<StyleWarning>): string {
  const instead = warning.fallback === null ? 'left out' : `drawn as ${warning.fallback}`;
  return `The ${warning.type} style ${warning.styleId} is not drawn: ${instead}.`;
}

/** The style whose element the front of an underlaid element goes in front of. */
const SKIN_HEALTH_STYLE = 'builtin:health.skin';

/** An element of the layout as the HUD draws it. */
interface PlacedPart {
  /** Replaced by `retarget` when only the placement changed. */
  element: Readonly<PlacedElement>;
  readonly part: HudElement;
  readonly style: HudStyle;
  /** What holds the part's display (and its underlay); the placement is theirs. */
  readonly holders: readonly Container[];
  /** When it shows by its spans; null: throughout. Replaced by `retarget`. */
  spans: SpanShowing | null;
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

/** When the elements of `look` with spans show in `scene`, by element id. */
function spansOf(look: Readonly<VideoLook>, scene: VideoScene): Map<string, SpanShowing> {
  if (look.spans === undefined) return new Map();
  return scene === 'gameplay' ? gameplaySpans(look.spans) : sceneSpans(look.spans, scene);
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
    const context = {
      skin: { textures, ini },
      hitWindows,
      theme: look.theme,
      colours: widgetColours(look.theme),
      media: look.media ?? windowAssetMedia(),
    };
    const spans = spansOf(look, scene);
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
      parts.push({ element, part, style, holders, spans: spans.get(element.id) ?? null });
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
    const byId = new Map(look.layout.elements.map((element) => [element.id, element]));
    const spans = spansOf(look, this.scene);
    for (const placed of this.parts) {
      placed.element = byId.get(placed.element.id)!;
      placed.spans = spans.get(placed.element.id) ?? null;
      // An element that no longer has spans shows again throughout.
      if (placed.spans === null) for (const holder of placed.holders) holder.visible = true;
    }
    return true;
  }

  /**
   * The box of each element drawn, in reference pixels before it is turned: its rectangle, or
   * for one without, where its style draws it (a widget's default box, the skin's place). A skin
   * element's box is the one it draws in, whose width follows the skin.
   */
  boxes(frame: Layout): Map<string, LayoutRect> {
    const boxes = new Map<string, LayoutRect>();
    const perReference = referenceScale(frame.height);
    for (const { element, part, style } of this.parts) {
      if (style.placement !== 'anchored') {
        const rect = element.rect ?? style.defaultBox;
        boxes.set(element.id, { x: rect.x, y: rect.y, width: rect.width, height: rect.height });
        continue;
      }
      const box = part.naturalBox!(frame);
      const perSkinPixel = frame.skinScale / perReference;
      const natural = {
        x: box.x * perSkinPixel,
        y: box.y * perSkinPixel,
        width: box.width * perSkinPixel,
        height: box.height * perSkinPixel,
      };
      const rect = element.rect;
      if (rect === null) {
        boxes.set(element.id, natural);
        continue;
      }
      // The part keeps its proportions: its height is the rectangle's, its width follows, and the
      // point it is aligned by stays at the same point of the rectangle.
      const ratio = natural.height > 0 ? rect.height / natural.height : 1;
      const width = natural.width * ratio;
      boxes.set(element.id, {
        x: rect.x + box.alignX * (rect.width - width),
        y: rect.y,
        width,
        height: rect.height,
      });
    }
    return boxes;
  }

  /** Places every element in the output frame. */
  layout(frame: FrameLayout): void {
    for (const placed of this.parts) {
      if (placed.style.placement === 'fill') {
        const rect = placed.element.rect ?? placed.style.defaultBox;
        (placed.part as FillingElement).resize(rect.width, rect.height);
      }
      const placement = this.placement(placed, frame);
      placed.part.layout({
        frame: frame.frame,
        resolution: frame.resolution * placement.contentScale,
      });
      for (const holder of placed.holders) {
        holder.position.set(placement.x, placement.y);
        holder.pivot.set(placement.pivotX, placement.pivotY);
        holder.scale.set(placement.scaleX, placement.scaleY);
        holder.rotation = placement.rotation;
        holder.alpha = placed.element.opacity;
      }
    }
  }

  private placement({ element, part, style }: PlacedPart, { frame }: FrameLayout): Placement {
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

  /**
   * Shows the state at beatmap time `time` of a frame of the gameplay clip `clip` (the time
   * line's id; null when the frame does not say, as in the player), which decides which elements
   * with spans show. Spans are read at `spanTime`: the beatmap time in the gameplay; in another
   * scene, the time in the scene's clip (its elements show the play's result, at its own time).
   */
  update(
    state: Readonly<HudState>,
    time: number,
    clip: string | null = null,
    spanTime = time,
  ): void {
    const clocked = state.videoTime === undefined ? (this.clock?.(time) ?? null) : null;
    const timed = clocked === null ? state : { ...state, videoTime: clocked };
    for (const { part, holders, spans } of this.parts) {
      part.update(timed, time);
      if (spans === null) continue;
      const shown = spanShows(spans, spanTime, clip);
      for (const holder of holders) holder.visible = shown;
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
