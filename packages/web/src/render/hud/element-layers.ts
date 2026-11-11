/**
 * The elements of the layout as an export draws them: one part for each element some clip of the
 * time line shows (`ElementLayers`), brought to the state a layer says and put where the clip's
 * box is. Unlike the `Hud`, which keeps every element of a scene in the layout's order with the
 * layout's places, this holds only the parts and their base places; what shows, in which order and
 * with which transform is the time line's (`FramePlan`), and the caller draws each part where it
 * stands in the plan.
 */

import { ELEMENT_TYPE_INFO, referenceScale } from '@ord/core';
import type { HitWindows, LayoutRect, PlacedElement, SkinIni, StyleWarning } from '@ord/core';
import { Container } from 'pixi.js';
import { windowAssetMedia } from '../media/asset-media.ts';
import type { SkinTextures } from '../skin-textures.ts';
import type { HudState, VideoLook } from '../types.ts';
import type { FrameLayout, HudElement } from './element.ts';
import { CustomText } from './custom-text.ts';
import { describeStyleWarning } from './hud.ts';
import { resolveHudStyle } from './hud-styles.ts';
import type { FillingElement, HudStyle } from './hud-styles.ts';
import { IDENTITY_PLACEMENT, placeAnchored, placeInBox } from './placement.ts';
import type { Placement } from './placement.ts';
import { widgetColours } from './widget.ts';

/** The style whose element the front of an underlaid element goes in front of. */
export const SKIN_HEALTH_STYLE = 'builtin:health.skin';

/** An element of the layout as the export draws it. */
interface Part {
  readonly element: Readonly<PlacedElement>;
  readonly part: HudElement;
  readonly style: HudStyle;
  readonly styleId: string;
  /** What holds the part's display; the base place is theirs. */
  readonly front: Container;
  /** What holds the part's underlay (drawn at the element's place, under the rest of the HUD); null without one. */
  readonly under: Container | null;
  /** What the part was last laid out for, to lay it out again only when that changes. */
  laidOut: string;
}

/** What `show` gives back: the holders to draw, in this order. */
export interface ShownElement {
  readonly under: Container | null;
  readonly front: Container;
}

export class ElementLayers {
  /** The elements drawn in another style than their own, or not drawn at all. */
  readonly warnings: readonly StyleWarning[];
  private readonly parts = new Map<string, Part>();
  private frame: FrameLayout | null = null;

  /**
   * Makes the parts of the elements of `look.layout` listed in `only` (no playfield; a hidden
   * element too, since a clip can show it). An element whose style is not drawn is left out.
   */
  constructor(
    textures: SkinTextures,
    ini: SkinIni,
    hitWindows: Readonly<HitWindows>,
    look: Readonly<VideoLook>,
    only: ReadonlySet<string>,
  ) {
    const context = {
      skin: { textures, ini },
      hitWindows,
      theme: look.theme,
      colours: widgetColours(look.theme),
      media: look.media ?? windowAssetMedia(),
    };
    const warnings: StyleWarning[] = [];
    for (const element of look.layout.elements) {
      if (element.type === 'playfield' || !only.has(element.id)) continue;
      const resolved = resolveHudStyle(element);
      if (resolved.warning !== null) warnings.push(resolved.warning);
      if (!('style' in resolved)) continue;
      const { style, options } = resolved;
      const part =
        style.placement === 'box'
          ? style.create(context, options, style.defaultBox)
          : style.create(context, options);
      part.setVisible(true);
      const front = new Container();
      front.addChild(part.display);
      let under: Container | null = null;
      if (part.underlay !== undefined) {
        under = new Container();
        under.addChild(part.underlay);
      }
      this.parts.set(element.id, {
        element,
        part,
        style,
        styleId: resolved.id,
        front,
        under,
        laidOut: '',
      });
    }
    for (const warning of warnings) console.warn(describeStyleWarning(warning));
    this.warnings = warnings;
  }

  /** Lays the parts out in `frame` (the renderer's frame layout); call before the first `show`. */
  layout(frame: FrameLayout): void {
    this.frame = frame;
    for (const placed of this.parts.values()) placed.laidOut = '';
  }

  /** Whether element `id` has a part (it is in the layout, shown by some clip, in a style that is drawn). */
  has(id: string): boolean {
    return this.parts.has(id);
  }

  /** The style `id` is drawn in, as the registry names it; undefined without a part. */
  styleOf(id: string): string | undefined {
    return this.parts.get(id)?.styleId;
  }

  private placed(id: string): Part {
    const placed = this.parts.get(id);
    if (placed === undefined) throw new RangeError(`Element ${id} has no part`);
    return placed;
  }

  private frameLayout(): FrameLayout {
    if (this.frame === null) throw new Error('The elements were not laid out');
    return this.frame;
  }

  /**
   * Element `id`'s box in reference pixels before any transform: `rect` when a clip gives one,
   * else where its style draws it (a widget's default box, the skin's place).
   */
  box(id: string, rect: Readonly<LayoutRect> | null): LayoutRect {
    const { part, style } = this.placed(id);
    if (rect !== null) return { ...rect };
    if (style.placement !== 'anchored') return { ...style.defaultBox };
    const { frame } = this.frameLayout();
    const natural = part.naturalBox!(frame);
    const perSkinPixel = frame.skinScale / referenceScale(frame.height);
    return {
      x: natural.x * perSkinPixel,
      y: natural.y * perSkinPixel,
      width: natural.width * perSkinPixel,
      height: natural.height * perSkinPixel,
    };
  }

  private placement(placed: Part, rect: Readonly<LayoutRect> | null): Placement {
    const { frame } = this.frameLayout();
    const { part, style, element } = placed;
    const { width: frameWidth, height: frameHeight } = frame;
    const anchor = element.anchor;
    if (style.placement === 'box') {
      const box = rect ?? style.defaultBox;
      const uniform = ELEMENT_TYPE_INFO[element.type].sizing === 'uniform';
      return placeInBox(
        { frameWidth, frameHeight, rect: box, anchor, rotation: 0 },
        style.defaultBox,
        uniform,
      );
    }
    if (style.placement === 'fill') {
      const box = rect ?? style.defaultBox;
      return placeInBox({ frameWidth, frameHeight, rect: box, anchor, rotation: 0 }, box, false);
    }
    if (rect === null) return IDENTITY_PLACEMENT;
    const box = part.naturalBox!(frame);
    return placeAnchored(
      { frameWidth, frameHeight, rect, anchor, rotation: 0 },
      box,
      frame.skinScale,
    );
  }

  /**
   * Brings element `id` to `state` at beatmap time `time` (`clock`: the file time of a picture
   * or video, ms) and puts it where a clip with box `rect` has it (before the clip's transform).
   * Returns the holders to draw, underlay first. A `dry` frame is not drawn: a picture or video
   * (which has a `clock`) shows a pure function of its time, so it is left alone then, which keeps
   * the frames a warm-up goes through from asking the media for frames nobody sees.
   */
  show(
    id: string,
    rect: Readonly<LayoutRect> | null,
    state: Readonly<HudState>,
    time: number,
    clock: number | null,
    dry = false,
  ): ShownElement {
    const placed = this.placed(id);
    const { part, style } = placed;
    if (style.placement === 'fill') {
      const box = rect ?? style.defaultBox;
      (part as FillingElement).resize(box.width, box.height);
    }
    const placement = this.placement(placed, rect);
    const resolution = this.frameLayout().resolution * placement.contentScale;
    const key = `${resolution}|${rect === null ? '' : `${rect.width}x${rect.height}`}`;
    if (placed.laidOut !== key) {
      placed.laidOut = key;
      part.layout({ frame: this.frameLayout().frame, resolution });
    }
    for (const holder of placed.under === null ? [placed.front] : [placed.under, placed.front]) {
      holder.position.set(placement.x, placement.y);
      holder.pivot.set(placement.pivotX, placement.pivotY);
      holder.scale.set(placement.scaleX, placement.scaleY);
      holder.rotation = 0;
      holder.alpha = 1;
    }
    if (dry && clock !== null) return { under: placed.under, front: placed.front };
    part.update(clock === null ? state : { ...state, videoTime: clock }, time);
    return { under: placed.under, front: placed.front };
  }

  /**
   * The lines of the text element `id` as drawn, in its own coordinates (see `CustomText.lineBoxes`);
   * null for an element that is no text, or has no part.
   */
  textLines(id: string): LayoutRect[] | null {
    const part = this.parts.get(id)?.part;
    return part instanceof CustomText ? part.lineBoxes() : null;
  }

  /** Forgets what an earlier attempt left behind (the combo pop in flight) in element `id`. */
  reset(id: string): void {
    this.parts.get(id)?.part.reset?.();
  }

  destroy(): void {
    for (const { part, front, under } of this.parts.values()) {
      part.destroy();
      front.destroy({ children: true });
      under?.destroy({ children: true });
    }
    this.parts.clear();
  }
}
