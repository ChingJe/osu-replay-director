/**
 * What a click on the studio's monitor can pick, worked out from the frame plan of the playhead
 * and not from what the screen happens to show: the layers in their real draw order (priority
 * included), each with the place its clip's transform gives it, and the shape that
 * counts as being on it. Pure, in the 1920x1080 reference frame, so that the same code serves
 * when the monitor draws the full composition.
 *
 * What needs the picture's content (the opacity of a picture or video at a point, the lines of a
 * text) is asked of a {@link PickSurface}, which the renderer's side implements.
 */

import type { ElementType, LayoutRect } from '@ord/core';
import { clipLayers } from '@ord/core/edit';
import type { ClipLayer, EditTimeline, FramePlan, Placement, VideoClip } from '@ord/core/edit';
import { apply, invert, placementMap } from '../../geometry/affine.ts';
import type { Affine } from '../../geometry/affine.ts';
import { REFERENCE_FRAME, boxOfPlay, centreOf } from '../../geometry/layer-place.ts';
import { clipName, clipTag } from '../timeline/labels.ts';
import type { ElementNames } from '../timeline/labels.ts';
import { trackLabel } from '../timeline/model.ts';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The corners of a turned box, clockwise from its top left. */
export type Quad = readonly [Point, Point, Point, Point];

/** What of a layer counts as being on it. */
export type PickShape = 'box' | 'alpha' | 'text';

/** The content a picture or text shows, asked at the points a click or a pointer move reaches. */
export interface PickSurface {
  /**
   * The opacity (0–1) of the picture or video the element `query.elementId` shows `query.clock` ms
   * into its file, at (`x`, `y`) of its box (reference pixels from the top left; the box is
   * `width`×`height`); null when it cannot say (the picture is not loaded): the whole box then
   * counts.
   */
  alphaAt(query: AlphaQuery): number | null;
  /**
   * The lines of the text element `elementId` as drawn, in its box's own coordinates (reference
   * pixels from the box's top left); null when it cannot say: the whole box then counts.
   * `onCard`: the plan has it over a card (else over the gameplay).
   */
  textLines(elementId: string, onCard: boolean): readonly LayoutRect[] | null;
}

/** Where in a picture or video element the opacity is asked. */
export interface AlphaQuery {
  readonly elementId: string;
  readonly clock: number | null;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A layer of the frame that a click can pick. */
export interface PickTarget {
  readonly clipId: string;
  /** The place of its track in `timeline.video`. */
  readonly track: number;
  readonly trackId: string;
  /** The clip's name, its track's label (V9) and its kind tag (VID), for the hover and the list. */
  readonly name: string;
  readonly trackLabel: string;
  readonly tag: string;
  readonly kind: ClipLayer['kind'];
  readonly elementId: string | null;
  /** Whether it is drawn over a card (else over the gameplay): what a text's lines are asked by. */
  readonly onCard: boolean;
  /** How far in its file a picture or video is, ms; null for the rest. */
  readonly clock: number | null;
  readonly shape: PickShape;
  /** The layer's box before its own transform: where its picture would be drawn untouched. */
  readonly box: LayoutRect;
  /** The part of the box the crop leaves, before the transform. */
  readonly shown: LayoutRect;
  /** The corners of `shown` where the transforms put them. */
  readonly quad: Quad;
  /** Where the box's points go, and the way back (null for a layer flattened to nothing). */
  readonly map: Affine;
  readonly inverse: Affine | null;
  /** Its opacity as drawn: its own and the clip's fades. */
  readonly opacity: number;
  /** On a locked track: drawn, but it cannot be picked. */
  readonly locked: boolean;
}

/** An opacity this low or lower is not there. */
export const MIN_PICK_OPACITY = 0.005;

/** A picture or video counts where its content is at least this opaque. */
export const MIN_PICK_ALPHA = 0.1;

/** How far a text's lines reach around their glyphs, reference pixels. */
export const TEXT_MARGIN = 4;

/** How near (CSS pixels) a second click must be to the first to go a layer deeper. */
export const SAME_SPOT = 4;

const MEDIA_TYPES: readonly ElementType[] = ['image', 'logo', 'video'];

/** The part of `box` that a crop (fractions of the box from each side) leaves. */
export function croppedRect(
  box: Readonly<LayoutRect>,
  crop: Readonly<Placement['crop']>,
): LayoutRect {
  return {
    x: box.x + crop[0] * box.width,
    y: box.y + crop[1] * box.height,
    width: Math.max(0, box.width * (1 - crop[0] - crop[2])),
    height: Math.max(0, box.height * (1 - crop[1] - crop[3])),
  };
}

/** The corners of `rect` after `map`. */
export function quadOf(map: Affine, rect: Readonly<LayoutRect>): Quad {
  const corner = (x: number, y: number): Point => {
    const [px, py] = apply(map, [x, y]);
    return { x: px, y: py };
  };
  return [
    corner(rect.x, rect.y),
    corner(rect.x + rect.width, rect.y),
    corner(rect.x + rect.width, rect.y + rect.height),
    corner(rect.x, rect.y + rect.height),
  ];
}

/** The axis-aligned box around some quads; null for none. */
export function boundsOf(quads: readonly Quad[]): LayoutRect | null {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const quad of quads) {
    for (const { x, y } of quad) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return left === Number.POSITIVE_INFINITY
    ? null
    : { x: left, y: top, width: right - left, height: bottom - top };
}

/** What the targets are made from. */
export interface PickInput {
  readonly plan: FramePlan;
  readonly timeline: Readonly<EditTimeline>;
  /** The layout's elements by id (their types, names). */
  readonly names: ElementNames;
  /** The boxes of the layers whose clip has no `rect` (`PlanInput.resolvedRects`). */
  readonly resolvedRects: ReadonlyMap<string, LayoutRect>;
}

/**
 * The box of a layer before its transform, the point it turns about and its opacity: as the
 * compositor draws it (see `geometry/layer-place.ts`); null when it has none.
 */
function boxOfLayer(
  layer: ClipLayer,
  input: Pick<PickInput, 'resolvedRects'>,
): { box: LayoutRect; centre: [number, number]; opacity: number } | null {
  const { resolvedRects } = input;
  switch (layer.kind) {
    case 'play':
    case 'fail': {
      // The picture is the whole frame; its clip's rectangle (the playfield's by default) only
      // says what it turns and scales about.
      const about = centreOf(boxOfPlay(layer.placement.rect, resolvedRects));
      return { box: REFERENCE_FRAME, centre: about, opacity: layer.placement.opacity };
    }
    case 'scene':
    case 'background':
      return {
        box: REFERENCE_FRAME,
        centre: centreOf(REFERENCE_FRAME),
        opacity: layer.placement.opacity,
      };
    case 'element': {
      const box = layer.placement.rect ?? resolvedRects.get(layer.elementId);
      if (box === undefined) return null;
      return { box, centre: centreOf(box), opacity: layer.placement.opacity };
    }
  }
}

/** The shape that counts as being on a layer of an element of `type`. */
function shapeOf(type: ElementType | undefined, offline: boolean): PickShape {
  if (offline || type === undefined) return 'box';
  if (MEDIA_TYPES.includes(type)) return 'alpha';
  return type === 'text' ? 'text' : 'box';
}

/**
 * The layers of `input.plan` a click can pick, front to back (the plan lists them back to
 * front). A layer at an opacity of 0.5 % or less is not there. A layer on a locked track is
 * listed, marked `locked`, so that the monitor can still outline it.
 */
export function pickTargets(input: PickInput): PickTarget[] {
  const { plan, timeline, names } = input;
  const clips = new Map<string, VideoClip>();
  for (const track of timeline.video) for (const clip of track.clips) clips.set(clip.id, clip);
  const targets: PickTarget[] = [];
  const layers = clipLayers(plan.layers);
  for (let index = layers.length - 1; index >= 0; index--) {
    const layer = layers[index]!;
    const placed = boxOfLayer(layer, input);
    const clip = clips.get(layer.clipId);
    const track = timeline.video[layer.track];
    if (placed === null || clip === undefined || track === undefined) continue;
    if (!(placed.opacity > MIN_PICK_OPACITY)) continue;
    const { placement } = layer;
    const map = placementMap(placement, placed.centre, 1);
    const shown = croppedRect(placed.box, placement.crop);
    const elementId = layer.kind === 'element' ? layer.elementId : null;
    const onCard = layer.kind === 'element' && layer.data.kind === 'result';
    const type = elementId === null ? undefined : names.get(elementId)?.type;
    targets.push({
      clipId: layer.clipId,
      track: layer.track,
      trackId: track.id,
      name: clipName(clip, names),
      trackLabel: trackLabel('video', layer.track),
      tag: clipTag(clip, names),
      kind: layer.kind,
      elementId,
      onCard,
      clock: layer.kind === 'element' ? layer.clock : null,
      shape: shapeOf(type, layer.kind === 'element' && layer.offline !== null),
      box: placed.box,
      shown,
      quad: quadOf(map, shown),
      map,
      inverse: invert(map),
      opacity: placed.opacity,
      locked: track.locked,
    });
  }
  return targets;
}

/** Whether `point` is on the content of `target` (not looking at whether it is locked). */
function isOn(target: PickTarget, point: Point, surface: PickSurface): boolean {
  if (target.inverse === null) return false;
  const [x, y] = apply(target.inverse, [point.x, point.y]);
  const { shown, box } = target;
  if (x < shown.x || x > shown.x + shown.width || y < shown.y || y > shown.y + shown.height) {
    return false;
  }
  if (target.shape === 'box' || target.elementId === null) return true;
  if (target.shape === 'alpha') {
    const alpha = surface.alphaAt({
      elementId: target.elementId,
      clock: target.clock,
      x: x - box.x,
      y: y - box.y,
      width: box.width,
      height: box.height,
    });
    return alpha === null || alpha >= MIN_PICK_ALPHA;
  }
  const lines = surface.textLines(target.elementId, target.onCard);
  if (lines === null) return true;
  const local = { x: x - box.x, y: y - box.y };
  return lines.some(
    (line) =>
      local.x >= line.x - TEXT_MARGIN &&
      local.x <= line.x + line.width + TEXT_MARGIN &&
      local.y >= line.y - TEXT_MARGIN &&
      local.y <= line.y + line.height + TEXT_MARGIN,
  );
}

/**
 * The targets under `point` (reference pixels), front to back, those on locked tracks left out.
 * `targets` is what {@link pickTargets} gave.
 */
export function hitsAt(
  targets: readonly PickTarget[],
  point: Point,
  surface: PickSurface,
): PickTarget[] {
  return targets.filter((target) => !target.locked && isOn(target, point, surface));
}

/** Where the last click was and what it could have picked, to go a layer deeper on the same spot. */
export interface LastPick {
  /** Where the pointer went down, CSS pixels. */
  readonly x: number;
  readonly y: number;
  /** The clips under it, front to back, and which was picked. */
  readonly ids: readonly string[];
  readonly index: number;
}

/**
 * Which of `hits` (front to back) a click picks. The front-most, unless: Alt picks the one
 * directly beneath the clip selected; a click again on the same spot (within {@link SAME_SPOT}
 * CSS pixels, over the same clips, with the clip it picked the one selected alone) picks the next
 * and, after the last, the front-most again. Ctrl never goes deeper. -1 when there is nothing.
 */
export function chooseHit(
  hits: readonly PickTarget[],
  click: { x: number; y: number; alt: boolean; ctrl: boolean },
  selected: readonly string[],
  last: LastPick | null,
): number {
  if (hits.length === 0) return -1;
  const ids = hits.map((hit) => hit.clipId);
  const primary = selected.at(-1);
  if (click.alt && primary !== undefined) {
    const at = ids.indexOf(primary);
    return at < 0 ? 0 : (at + 1) % ids.length;
  }
  if (
    !click.ctrl &&
    last !== null &&
    Math.hypot(click.x - last.x, click.y - last.y) <= SAME_SPOT &&
    last.ids.length === ids.length &&
    last.ids.every((id, at) => id === ids[at]) &&
    selected.length === 1 &&
    selected[0] === ids[last.index]
  ) {
    return (last.index + 1) % ids.length;
  }
  return 0;
}

/**
 * Which of `hits` (front to back) a press grabs, and so what the pointer outlines before it: the
 * one function both the hover and the press ask. The front-most, unless Alt picks the one beneath
 * the clip selected, or the press is again on the spot the selected clip was picked from (see
 * {@link chooseHit}), where it grabs that clip, so that it can be dragged; a click that then moves
 * nothing goes deeper (`chooseHit`). What is selected does not matter otherwise: a large
 * selected clip does not take the presses meant for those drawn over it. -1 when there is nothing.
 */
export function grabbedHit(
  hits: readonly PickTarget[],
  click: { x: number; y: number; alt: boolean; ctrl: boolean },
  selected: readonly string[],
  last: LastPick | null,
): number {
  if (hits.length === 0) return -1;
  const next = chooseHit(hits, click, selected, last);
  if (click.alt || click.ctrl || last === null || next === 0) return next;
  // `chooseHit` went deeper: the press is on the spot of the last pick, on the clip it picked.
  // Where the cycle wraps back to the front-most (`next` is 0, returned above) hover and press
  // agree as well: both name the front-most clip. So the layer at the back is reached by the
  // cycle of clicks (each one a layer deeper), never by a drag, which grabs the clip picked.
  return last.index;
}

/** The clips of `ids` that are layers of the frame (an edit of the picture refuses the others), in `ids` order. */
export function clipsOnPicture(targets: readonly PickTarget[], ids: readonly string[]): string[] {
  const here = new Set(targets.map((target) => target.clipId));
  return ids.filter((id) => here.has(id));
}
