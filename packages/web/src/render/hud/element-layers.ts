/**
 * The looks of the element clips as an export draws them: one part for each distinct look some
 * clip of the time line has (`ElementLayers`), brought to the state a layer says and put where the
 * clip's box is. Clips of one look (the two halves of a split clip, two clips of one style and
 * options) share a part, so the caller `show`s it right before it draws each layer. Unlike the
 * `Hud`, which keeps every look in the track order with the clips' places, this holds only the
 * parts and their base places; what shows, in which order and with which transform is the time
 * line's (`FramePlan`), and the caller draws each part where it stands in the plan.
 */

import { ELEMENT_TYPE_INFO, referenceScale, shapeOfSize } from '@ord/core';
import type { Anchor, HitWindows, LayoutRect, SkinIni, StyleWarning } from '@ord/core';
import { Container } from 'pixi.js';
import { lookKey } from '@ord/core/edit';
import type { OwnValues } from '@ord/core/edit';
import type { Texture } from 'pixi.js';
import { windowAssetMedia } from '../media/asset-media.ts';
import type { PackFailure } from '../pack/undrawn.ts';
import type { SkinTextures } from '../skin-textures.ts';
import type { HudState, PartLook, VideoLook } from '../types.ts';
import type { FrameLayout, HudElement } from './element.ts';
import { describeStyleWarning } from './hud.ts';
import { ownBoxOf, resolveHudStyle } from './hud-styles.ts';
import type { FillingElement, HudStyle } from './hud-styles.ts';
import { IDENTITY_PLACEMENT, placeAnchored, placeInBox } from './placement.ts';
import type { Placement } from './placement.ts';
import { skinSourceOf } from './skin-source.ts';
import { widgetColours } from './widget.ts';

/** The style whose element the front of an underlaid element goes in front of. */
export const SKIN_HEALTH_STYLE = 'builtin:health.skin';

/** A look as the export draws it. */
interface Part {
  readonly look: PartLook;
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
   * Makes the parts of the looks of `look.looks`. A look whose style is not drawn is left out.
   */
  constructor(
    textures: SkinTextures,
    ini: SkinIni,
    hitWindows: Readonly<HitWindows>,
    look: Readonly<VideoLook>,
    background: () => Texture | null = () => null,
  ) {
    const own = { textures, ini };
    const context = {
      skin: own,
      hitWindows,
      media: look.media ?? windowAssetMedia(),
      background,
    };
    const warnings: StyleWarning[] = [];
    for (const clipLook of look.looks ?? []) {
      const resolved = resolveHudStyle(clipLook, clipLook.shape);
      if (resolved.warning !== null) warnings.push(resolved.warning);
      if (!('style' in resolved)) continue;
      const { style, options } = resolved;
      // Each element is drawn with its own theme, player values and rows, and the skin of its clip.
      const given = {
        ...context,
        skin: skinSourceOf(clipLook, look) ?? own,
        theme: clipLook.theme,
        colours: widgetColours(clipLook.theme),
        player: clipLook.player,
        rows: clipLook.rows,
        siteKey: lookKey(clipLook),
        skinId: clipLook.skinId,
      };
      const part =
        style.placement === 'box'
          ? style.create(given, options, style.defaultBox)
          : style.create(given, options);
      part.setVisible(true);
      const front = new Container();
      front.addChild(part.display);
      let under: Container | null = null;
      if (part.underlay !== undefined) {
        under = new Container();
        under.addChild(part.underlay);
      }
      this.parts.set(clipLook.key, {
        look: clipLook,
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

  /** Whether the look `key` has a part (some clip has it, in a style that is drawn). */
  has(key: string): boolean {
    return this.parts.has(key);
  }

  /** The style the look `key` is drawn in, as the registry names it; undefined without a part. */
  styleOf(key: string): string | undefined {
    return this.parts.get(key)?.styleId;
  }

  private placed(key: string): Part {
    const placed = this.parts.get(key);
    if (placed === undefined) throw new RangeError(`Look ${key} has no part`);
    return placed;
  }

  private frameLayout(): FrameLayout {
    if (this.frame === null) throw new Error('The elements were not laid out');
    return this.frame;
  }

  /**
   * The box of the look `key` in reference pixels before any transform: `rect` when a clip gives
   * one, else where its style draws it (a widget's default box, the skin's place).
   */
  box(key: string, rect: Readonly<LayoutRect> | null): LayoutRect {
    const { part, style } = this.placed(key);
    if (rect !== null) return { ...rect };
    const { frame } = this.frameLayout();
    if (style.placement !== 'anchored') return { ...ownBoxOf(style, shapeOfSize(frame)) };
    const natural = part.naturalBox!(frame);
    const perSkinPixel = frame.skinScale / referenceScale(frame);
    return {
      x: natural.x * perSkinPixel,
      y: natural.y * perSkinPixel,
      width: natural.width * perSkinPixel,
      height: natural.height * perSkinPixel,
    };
  }

  private placement(placed: Part, rect: Readonly<LayoutRect> | null, anchor: Anchor): Placement {
    const { frame } = this.frameLayout();
    const { part, style, look } = placed;
    const { width: frameWidth, height: frameHeight } = frame;
    if (style.placement === 'box') {
      const box = rect ?? ownBoxOf(style, shapeOfSize(frame));
      const uniform = ELEMENT_TYPE_INFO[look.type].sizing === 'uniform';
      return placeInBox(
        { frameWidth, frameHeight, rect: box, anchor, rotation: 0 },
        style.defaultBox,
        uniform,
      );
    }
    if (style.placement === 'fill') {
      const box = rect ?? ownBoxOf(style, shapeOfSize(frame));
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
   * Brings the part of look `key` to `state` at beatmap time `time` (`clock`: the time of the
   * moving pictures it shows, ms; `clipId`: the clip drawn, `own`: its own values) and puts it where a clip with box `rect` and
   * `anchor` has it (before the clip's transform). Returns the holders to draw, underlay first. What a part shows is a
   * function of the state and the time alone (it keeps nothing from one frame to the next but
   * caches), so a frame that is skipped needs no call: the one after it shows what it would have.
   * Clips of one look share the part: call it right before drawing each clip's layer.
   */
  show(
    key: string,
    rect: Readonly<LayoutRect> | null,
    anchor: Anchor,
    state: Readonly<HudState>,
    time: number,
    clock: number,
    clipId?: string,
    own?: OwnValues,
  ): ShownElement {
    const placed = this.placed(key);
    const { part, style } = placed;
    if (style.placement === 'fill') {
      const box = rect ?? style.defaultBox;
      (part as FillingElement).resize(box.width, box.height);
    }
    const placement = this.placement(placed, rect, anchor);
    const resolution = this.frameLayout().resolution * placement.contentScale;
    const laidFor = `${resolution}|${rect === null ? '' : `${rect.width}x${rect.height}`}`;
    if (placed.laidOut !== laidFor) {
      placed.laidOut = laidFor;
      part.layout({ frame: this.frameLayout().frame, resolution });
    }
    for (const holder of placed.under === null ? [placed.front] : [placed.under, placed.front]) {
      holder.position.set(placement.x, placement.y);
      holder.pivot.set(placement.pivotX, placement.pivotY);
      holder.scale.set(placement.scaleX, placement.scaleY);
      holder.rotation = 0;
      holder.alpha = 1;
    }
    part.update(
      {
        ...state,
        videoTime: clock,
        ...(clipId === undefined ? {} : { clipId }),
        ...(own === undefined ? {} : { own }),
      },
      time,
    );
    return { under: placed.under, front: placed.front };
  }

  /** Why the look `key` was not drawn when it was last shown; null when it was, or has no part. */
  failureOf(key: string): PackFailure | null {
    return this.parts.get(key)?.part.failure?.() ?? null;
  }

  /**
   * The lines of the text of the look `key` as drawn, in its own coordinates (see
   * `HudElement.lineBoxes`); null for a look with no wrapping text, or no part.
   */
  textLines(key: string): LayoutRect[] | null {
    const lines = this.parts.get(key)?.part.lineBoxes?.() ?? [];
    return lines.length === 0 ? null : lines;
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
