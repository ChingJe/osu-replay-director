/**
 * The HUD: one part for each look the video's element clips have (but the playfield, which the
 * renderer draws), each drawn in its style (`hud-styles.ts`) and placed where a clip of that look
 * puts it at the time shown (`placement.ts`): moved and scaled to its rectangle, turned, made
 * translucent. A look with no clip at the time shown is hidden; without a time line (the play is
 * not loaded yet) nothing but the playfield is drawn. Parts are stacked by the time line's tracks
 * (`TrackStack`). The default look is
 * the skin's HUD, the skip button and the countdown, then the built-in info elements in their
 * boxes, as the default time line has them.
 *
 * As in stable, the song progress pie's fill is behind the skin's health bar and its border and
 * dot in front (a skin's full-window `scorebar-bg` frames the score and the pie; stable footage
 * with a skin that has one shows the dot over an opaque part of `scorebar-bg`, the fill only where that is
 * translucent): a part with an underlay has the underlay at its place in the order and the
 * rest just in front of the next skin health bar.
 */

import { Container } from 'pixi.js';
import { lookKey } from '@ord/core/edit';
import type { OwnValues } from '@ord/core/edit';
import type { Texture } from 'pixi.js';
import { ELEMENT_TYPE_INFO, REFERENCE_FRAMES, referenceScale, shapeOfSize } from '@ord/core';
import type { Anchor, HitWindows, LayoutRect, PackCursor, SkinIni, StyleWarning } from '@ord/core';
import type { Layout } from '../layout.ts';
import type { SkinTextures } from '../skin-textures.ts';
import { TrackStack } from '../track-stack.ts';
import { placedBox } from '../../geometry/affine.ts';
import { skinSourceOf } from './skin-source.ts';
import type {
  ElementShown,
  ElementsShown,
  HudState,
  PartLook,
  StackedLook,
  VideoLook,
} from '../types.ts';
import type { FrameLayout, HudElement } from './element.ts';
import { windowAssetMedia } from '../media/asset-media.ts';
import type { AssetMedia } from '../media/asset-media.ts';
import { elementTime } from './custom-picture.ts';
import { ownBoxOf, resolveHudStyle } from './hud-styles.ts';
import type { FillingElement, HudStyle } from './hud-styles.ts';
import { IDENTITY_PLACEMENT, placeAnchored, placeInBox } from './placement.ts';
import type { Placement } from './placement.ts';
import { widgetColours } from './widget.ts';

/** A look as the HUD draws it now (`Hud.drawn`). */
export interface DrawnPart {
  /** The look's key. */
  readonly id: string;
  readonly visible: boolean;
  readonly box: LayoutRect;
  readonly rotation: number;
  readonly opacity: number;
}

/** No element: the playfield alone. */
export function defaultVideoLook(): VideoLook {
  return {};
}

/** A style warning for the user (and the log). */
export function describeStyleWarning(warning: Readonly<StyleWarning>): string {
  const instead = warning.fallback === null ? 'left out' : `drawn as ${warning.fallback}`;
  return `The ${warning.type} style ${warning.styleId} is not drawn: ${instead}.`;
}

/**
 * What a clip of the time line shows of `placed` (undefined: no clip is there, so it hides): the
 * style's own box turned into where the clip puts it (its own box, if it has one), by the same map
 * the export draws the part with, which for a box is a centre moved, a size scaled and a turn.
 */
function shownOf(
  placed: Readonly<PlacedPart>,
  clip: ElementShown | undefined,
  frame: Layout,
): Shown {
  const base = boxOf(placed, null, frame);
  if (clip === undefined) {
    return { visible: false, rect: base, rotation: 0, opacity: 1, anchor: 'auto' };
  }
  const moved = placedBox(clip.placement.rect ?? base, clip.placement);
  return {
    visible: clip.opacity > 0,
    rect: moved.rect,
    rotation: moved.rotation,
    opacity: clip.opacity,
    anchor: clip.anchor,
  };
}

/** Whether `a` and `b` show a part the same (compared number by number, once per frame). */
function sameShown(a: Readonly<Shown> | null, b: Readonly<Shown> | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.visible === b.visible &&
    a.anchor === b.anchor &&
    a.rotation === b.rotation &&
    a.opacity === b.opacity &&
    a.rect.x === b.rect.x &&
    a.rect.y === b.rect.y &&
    a.rect.width === b.rect.width &&
    a.rect.height === b.rect.height
  );
}

/** The state a part is updated with: `timed`, with what its clip says of it. */
function stateOf(
  { clip, fileClock, own, cursor }: Readonly<PlacedPart>,
  timed: HudState,
): HudState {
  if (clip === null && fileClock === null && own === undefined && cursor === undefined)
    return timed;
  return {
    ...timed,
    ...(cursor === undefined ? {} : { cursor }),
    ...(clip === null ? {} : { clipId: clip }),
    // A moving picture plays from where its own clip starts.
    ...(fileClock === null ? {} : { videoTime: fileClock }),
    ...(own === undefined ? {} : { own }),
  };
}

/** The box a part is drawn in when it has `rect` (null: its style's own place and size; see `Hud.boxes`). */
function boxOf(
  { part, style }: Readonly<PlacedPart>,
  rect: Readonly<LayoutRect> | null,
  frame: Layout,
): LayoutRect {
  if (style.placement !== 'anchored') {
    const own = rect ?? ownBoxOf(style, shapeOfSize(frame));
    return { x: own.x, y: own.y, width: own.width, height: own.height };
  }
  const perReference = referenceScale(frame);
  const box = part.naturalBox!(frame);
  const perSkinPixel = frame.skinScale / perReference;
  const natural = {
    x: box.x * perSkinPixel,
    y: box.y * perSkinPixel,
    width: box.width * perSkinPixel,
    height: box.height * perSkinPixel,
  };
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

/** The style whose part the front of an underlaid part goes in front of. */
const SKIN_HEALTH_STYLE = 'builtin:health.skin';

/** A look as the HUD draws it. */
interface PlacedPart {
  readonly look: PartLook | StackedLook;
  readonly part: HudElement;
  readonly style: HudStyle;
  /** What holds the part's display (and its underlay); the placement is theirs. */
  readonly holders: readonly Container[];
  /** What the time line shows of it now; null before the first `follow` (hidden). */
  shown: Shown | null;
  /** The clip that shows it now; null while none does. */
  clip: string | null;
  /** The time of the moving pictures of its clip (see `ElementShown.clock`); null while no clip shows it. */
  fileClock: number | null;
  /** The own values of its clip (see `ElementShown.own`). */
  own: OwnValues | undefined;
  cursor: PackCursor | null | undefined;
  /** Whether the part was last told to show. */
  visible: boolean;
}

/** A part as the time line shows it: where (the box before the turn), how turned and opaque. */
interface Shown {
  readonly visible: boolean;
  readonly rect: LayoutRect;
  readonly rotation: number;
  readonly opacity: number;
  readonly anchor: Anchor;
}

/**
 * What decides which parts the HUD makes, how they look and how they are stacked: the looks, and
 * which loaded skin each part that draws the skin's pictures is made with (`skinSourceOf`).
 */
function structureOf(look: Readonly<VideoLook>): string {
  return JSON.stringify(
    (look.looks ?? []).map((part) => [
      part.key,
      lookKey(part),
      'track' in part ? part.track : null,
      part.environment ?? null,
      skinSourceOf(part, look)?.token ?? null,
    ]),
  );
}

/** A front waiting for the next skin health bar, and the holder it follows without one. */
interface WaitingFront {
  readonly front: Container;
  readonly after: Container;
}

/**
 * The parts of the look of the video over the gameplay: the HUD over and under the playfield. A
 * look may be drawn only where a clip of the time line shows it (`VideoLook.shown`).
 */
export class Hud {
  readonly stack: TrackStack;
  /** The looks drawn in another style than their own, or not drawn at all. */
  readonly warnings: readonly StyleWarning[];
  private readonly parts: readonly PlacedPart[];
  private readonly structure: string;
  private readonly media: AssetMedia;
  private readonly showsVideos: boolean;
  private shown = true;
  /** What the time line shows at a video time (replaced by `retarget`); null without. */
  private timeline: ElementsShown | null;
  /** Where the parts were last laid out; null before the first `layout`. */
  private frameLayout: FrameLayout | null = null;

  constructor(
    textures: SkinTextures,
    ini: SkinIni,
    hitWindows: Readonly<HitWindows>,
    look: Readonly<VideoLook> = defaultVideoLook(),
    background: () => Texture | null = () => null,
    stack = new TrackStack(REFERENCE_FRAMES.horizontal),
  ) {
    this.stack = stack;
    this.structure = structureOf(look);
    this.timeline = look.shown ?? null;
    const own = { textures, ini };
    this.media = look.media ?? windowAssetMedia();
    const context = {
      skin: own,
      hitWindows,
      media: this.media,
      background,
    };
    const warnings: StyleWarning[] = [];
    const parts: PlacedPart[] = [];
    const stacked: Container[] = [];
    let waiting: WaitingFront[] = [];
    for (const clipLook of look.looks ?? []) {
      const resolved = resolveHudStyle(clipLook, clipLook.shape);
      if (resolved.warning !== null) warnings.push(resolved.warning);
      if (!('style' in resolved)) continue;
      const { style, options } = resolved;
      const track = 'track' in clipLook ? clipLook.track : 0;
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
      if (style.placement === 'fill') {
        (part as FillingElement).resize(style.defaultBox.width, style.defaultBox.height);
      }
      part.setVisible(false);
      const holder = new Container({ label: `element ${clipLook.key}`, zIndex: track });
      holder.addChild(part.display);
      const holders = [holder];
      if (part.underlay !== undefined) {
        const under = new Container({ zIndex: track });
        under.addChild(part.underlay);
        holders.unshift(under);
        stacked.push(under);
        waiting.push({ front: holder, after: under });
      } else {
        stacked.push(holder);
        if (resolved.id === SKIN_HEALTH_STYLE) {
          for (const { front } of waiting) {
            front.zIndex = track;
            stacked.push(front);
          }
          waiting = [];
        }
      }
      parts.push({
        look: clipLook,
        part,
        style,
        holders,
        shown: null,
        clip: null,
        fileClock: null,
        own: undefined,
        cursor: undefined,
        visible: false,
      });
    }
    for (const entry of waiting) {
      stacked.splice(stacked.indexOf(entry.after) + 1, 0, entry.front);
    }
    for (const node of stacked) stack.add(node, node.zIndex);
    for (const warning of warnings) console.warn(describeStyleWarning(warning));
    this.warnings = warnings;
    this.parts = parts;
    this.showsVideos = parts.some(({ part }) => part.video != null);
  }

  /**
   * Takes the time line of `look` when it differs from the HUD's own look in
   * nothing else (a clip moved, resized or turned in the editor, trimmed or split), so that the
   * parts are kept; returns whether it did. The places apply from the next `update`.
   */
  retarget(look: Readonly<VideoLook>): boolean {
    if (structureOf(look) !== this.structure) return false;
    this.timeline = look.shown ?? null;
    // Worked out again by the next `update`.
    for (const placed of this.parts) placed.shown = null;
    return true;
  }

  /**
   * The box of each look drawn, in reference pixels before it is turned: where its style draws it
   * (a widget's default box, the skin's place), by the look's key. A skin part's box is the one
   * it draws in, whose width follows the skin. (The studio works out its clips' places from them.)
   */
  boxes(frame: Layout): Map<string, LayoutRect> {
    const boxes = new Map<string, LayoutRect>();
    for (const placed of this.parts)
      boxes.set(
        'look' in placed.look ? placed.look.look : placed.look.key,
        boxOf(placed, null, frame),
      );
    return boxes;
  }

  /** What each part is drawn as now: its box (where the time line puts it), whether it shows, its turn (degrees) and its opacity. */
  drawn(frame: Layout): DrawnPart[] {
    return this.parts.map((placed) => {
      const { shown } = placed;
      return {
        id: placed.look.key,
        visible: shown?.visible ?? false,
        box: shown === null ? boxOf(placed, null, frame) : boxOf(placed, shown.rect, frame),
        rotation: shown?.rotation ?? 0,
        opacity: shown?.opacity ?? 1,
      };
    });
  }

  /**
   * The lines of the text drawn by the look `key` as drawn, in its own coordinates (see
   * `HudElement.lineBoxes`); null for a look with no wrapping text, or not drawn.
   */
  textLines(key: string): LayoutRect[] | null {
    const placed = this.parts.find((entry) => entry.look.key === key);
    const lines = placed?.part.lineBoxes?.() ?? [];
    return lines.length === 0 ? null : lines;
  }

  /** Places every part in the output frame. */
  layout(frame: FrameLayout): void {
    this.frameLayout = frame;
    for (const placed of this.parts) this.place(placed, frame);
  }

  /** Places one part as the time line shows it and shows or hides it. */
  private place(placed: PlacedPart, frame: FrameLayout): void {
    const { shown } = placed;
    const visible = shown?.visible ?? false;
    if (placed.style.placement === 'fill') {
      const rect = shown?.rect ?? placed.style.defaultBox;
      (placed.part as FillingElement).resize(rect.width, rect.height);
    }
    const placement = this.placement(placed, shown, frame);
    placed.part.layout({
      frame: frame.frame,
      resolution: frame.resolution * placement.contentScale,
    });
    if (placed.visible !== visible) {
      placed.visible = visible;
      placed.part.setVisible(visible);
    }
    for (const holder of placed.holders) {
      holder.position.set(placement.x, placement.y);
      holder.pivot.set(placement.pivotX, placement.pivotY);
      holder.scale.set(placement.scaleX, placement.scaleY);
      holder.rotation = placement.rotation;
      holder.alpha = shown?.opacity ?? 1;
    }
  }

  private placement(
    { part, style, look }: PlacedPart,
    shown: Readonly<Shown> | null,
    { frame }: FrameLayout,
  ): Placement {
    const { width: frameWidth, height: frameHeight } = frame;
    const anchor = shown?.anchor ?? 'auto';
    const rotation = shown?.rotation ?? 0;
    const rectOf = shown?.rect ?? null;
    if (style.placement === 'box') {
      const rect = rectOf ?? ownBoxOf(style, shapeOfSize(frame));
      const uniform = ELEMENT_TYPE_INFO[look.type].sizing === 'uniform';
      const input = { frameWidth, frameHeight, rect, anchor, rotation };
      return placeInBox(input, style.defaultBox, uniform);
    }
    if (style.placement === 'fill') {
      // Drawn at the rectangle's own size: placed as a box at its natural size.
      const rect = rectOf ?? ownBoxOf(style, shapeOfSize(frame));
      return placeInBox({ frameWidth, frameHeight, rect, anchor, rotation }, rect, false);
    }
    if (rectOf === null && rotation === 0) return IDENTITY_PLACEMENT;
    const box = part.naturalBox!(frame);
    // Without a rectangle: where the skin puts it in this frame, in reference pixels from the
    // frame's left edge (to be turned about), so placed by the left edge to come back to it.
    const perSkinPixel = frame.skinScale / referenceScale(frame);
    const rect = rectOf ?? {
      x: box.x * perSkinPixel,
      y: box.y * perSkinPixel,
      width: box.width * perSkinPixel,
      height: box.height * perSkinPixel,
    };
    const input = {
      frameWidth,
      frameHeight,
      rect,
      anchor: rectOf === null ? ('left' as const) : anchor,
      rotation,
    };
    return placeAnchored(input, box, frame.skinScale);
  }

  /**
   * Shows the state at beatmap time `time`, `at` in the video unless the state says when, with the
   * play drawn in the skin `skinId` (null: not known).
   */
  update(
    state: Readonly<HudState>,
    time: number,
    at: number | null = null,
    skinId: string | null = null,
  ): void {
    const moment = state.videoTime ?? at;
    this.follow(moment);
    const timed: HudState = { ...state };
    if (moment !== null) timed.videoTime = moment;
    if (skinId !== null) timed.skinId = skinId;
    const states = this.parts.map((placed) => ({ placed, state: stateOf(placed, timed) }));
    if (this.showsVideos || this.timeline !== null) this.tellMedia(states, time);
    for (const { placed, state } of states) placed.part.update(state, time);
  }

  /**
   * Tells the media which clips show its files. Only for a HUD with videos or a time line: one of
   * a renderer that draws a play alone would clear what another drawing from the same media shows.
   */
  private tellMedia(
    states: readonly { placed: PlacedPart; state: HudState }[],
    time: number,
  ): void {
    this.media.onScreen(
      states.flatMap(({ placed: { part, clip, shown }, state }) => {
        if (clip === null || shown?.visible !== true) return [];
        const at = elementTime(state, time);
        const pictures = (part.pictureKeys?.() ?? []).map((file) => ({
          file,
          loop: false,
          clip,
          time: at,
        }));
        return part.video == null ? pictures : [{ ...part.video, clip, time: at }, ...pictures];
      }),
    );
  }

  /**
   * Brings the parts to what the time line shows of them at the video time `at` (see
   * `VideoLook.shown`): a look with no clip there hides, the others are placed as their clips
   * place them (of two clips of one look, the one in front). A part is placed again only when
   * what it shows changed. Crops are not drawn.
   */
  private follow(at: number | null): void {
    const frame = this.frameLayout;
    if (frame === null) return;
    const clips = this.timeline?.(at) ?? null;
    // Of the clips that show one look the last (the one in front) is drawn.
    const byLook = new Map<string, [id: string, clip: ElementShown]>();
    for (const [id, clip] of clips ?? []) byLook.set(`${clip.look}@${clip.track}`, [id, clip]);
    for (const placed of this.parts) {
      const [id, clip] = byLook.get(placed.look.key) ?? [null, undefined];
      placed.clip = id;
      placed.fileClock = clip?.clock ?? null;
      placed.own = clip?.own;
      placed.cursor = clip?.cursor;
      for (const holder of placed.holders) this.stack.dissolve(holder, clip?.side ?? null);
      const next = shownOf(placed, clip, frame.frame);
      if (sameShown(next, placed.shown)) continue;
      placed.shown = next;
      this.place(placed, frame);
    }
  }

  /** Whether it draws no part at all. */
  get empty(): boolean {
    return this.parts.length === 0;
  }

  /** Shows or hides the whole HUD (the "hide UI" toggle), leaving each part's own setting. */
  setShown(shown: boolean): void {
    this.shown = shown;
    for (const { holders } of this.parts) for (const holder of holders) holder.visible = shown;
  }

  get isShown(): boolean {
    return this.shown;
  }

  destroy(): void {
    for (const { part, holders } of this.parts) {
      part.destroy();
      for (const holder of holders) holder.destroy({ children: true });
    }
  }
}
