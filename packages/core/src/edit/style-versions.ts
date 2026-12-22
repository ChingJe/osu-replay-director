/**
 * Putting another style in the place of the one a clip, card or thumbnail is drawn in, keeping what
 * the person set: what the page does when a watched folder of styles is saved again (a clip drawn
 * in one of the folder's earlier versions is drawn in the version shown now), when a folder is
 * made or opened for the clips selected, and when it is installed. What the person set stays (see
 * `carryOptions`), and nothing else of a clip changes: its theme, keyframes, skin, player values,
 * rows and place stay as they are. A clip a pick does not name is not touched, and a clip already
 * in the style picked is returned as it is.
 */

import { carryOptions } from '../scenes/carry-options.ts';
import type { SceneLooks } from '../style-packs/scene-styles.ts';
import { keptBoxOf, samePlace, sameBox, withKeptBox } from './kept-box.ts';
import type { KeptBox } from './kept-box.ts';
import { boxAfterStyleChange, resizedInPlace } from '../styles/reference-frame.ts';
import type { LayoutRect, StylePlace } from '../styles/reference-frame.ts';
import type { OptionSchema, OptionValues } from '../styles/option-schema.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { ThumbnailDesign } from '../thumbnail/design.ts';
import type { EditTimeline, ElementClip, SceneClip } from './edit-timeline.ts';
import { frameOfTimeline } from './frame-shape.ts';

/**
 * Which style a clip is to be drawn in: the style's id, or null for a clip to leave as it is. A
 * style it names that is the clip's own is left too.
 */
export type StylePick = (clip: Readonly<ElementClip | SceneClip>) => string | null;

/** One place of a folder: the ids of every version it made, and the one it shows now. */
export interface StyleVersionSwap {
  /** The ids of the versions of this place (the folder's family there). */
  readonly family: ReadonlySet<string>;
  /** The version drawn now: an id of the family. */
  readonly to: string;
}

/** The style `styleId` is to be drawn in by `swaps` (null: none of the places holds it). */
export function familyTarget(swaps: readonly StyleVersionSwap[], styleId: string): string | null {
  const swap = swaps.find((entry) => entry.family.has(styleId));
  return swap === undefined || swap.to === styleId ? null : swap.to;
}

/** What replacing a style needs to know of the styles. */
export interface StyleVersionContext {
  /** Every style the page has, the versions of the folder included. */
  readonly styles: StyleRegistry;
  /** How a style is placed and how large its own box is (undefined: the style is not drawn). */
  readonly placeOf: (styleId: string) => StylePlace | undefined;
}

function optionsOf(registry: StyleRegistry, styleId: string): OptionSchema {
  return registry.get(styleId)?.options ?? [];
}

/** The option values after the style changes from `from` to `to`. */
function carriedValues(
  context: StyleVersionContext,
  values: OptionValues,
  from: string,
  to: string,
): OptionValues {
  return carryOptions(values, optionsOf(context.styles, from), optionsOf(context.styles, to));
}

/**
 * The box of a clip that has one of its own after its style changes from `from` to `to`, and what
 * is kept to undo it. The same where the two are drawn in boxes of one size; scaled by the ratio
 * of the two natural sizes where they are not, staying where it is anchored (the size the person
 * gave is kept, not reset); without a box of its own (null) the clip follows the new style's own
 * place and size. A style that is not known is no reason to take a box away: it stays. The box
 * is worked out from the one the clip had before the first change (see `KeptBox`) while it is
 * still the one that change gave, so that the result does not depend on the way there.
 */
function boxAfter(
  context: StyleVersionContext,
  clip: Readonly<ElementClip>,
  options: OptionValues,
  to: string,
  frame: Readonly<LayoutRect>,
): { rect: LayoutRect | null; options: OptionValues } {
  const current = clip.transform.rect;
  const toPlace = context.placeOf(to);
  const kept = keptBoxOf(clip.options);
  const untouched = kept !== undefined && sameBox(kept.shown, current);
  const baseRect = untouched ? kept.origin : current;
  const basePlace = untouched ? kept.place : (context.placeOf(clip.styleId) ?? null);
  const done = (rect: LayoutRect | null, box: KeptBox | null) => ({
    rect,
    options: withKeptBox(options, box),
  });
  if (baseRect === null) return done(null, null);
  // A style that is not known tells nothing of how a box is to change: it stays as it is, and
  // what it was before is kept for the styles that come after.
  if (basePlace === null || toPlace === undefined) {
    const rect = current === null ? null : { ...current };
    return done(rect, untouched ? kept : { origin: baseRect, place: basePlace, shown: rect });
  }
  const how = boxAfterStyleChange(basePlace, toPlace);
  let rect: LayoutRect | null;
  if (how === 'keep') {
    rect = { ...baseRect };
  } else if (how === 'own') {
    rect = null;
  } else {
    // A size means both are drawn in boxes of their own, so the base place has a natural size.
    const old = basePlace.placement === 'anchored' ? null : basePlace.defaultBox;
    rect =
      old === null || old.width <= 0 || old.height <= 0
        ? resizedInPlace(baseRect, how, frame)
        : resizedInPlace(
            baseRect,
            {
              width: Math.max(1, (baseRect.width * how.width) / old.width),
              height: Math.max(1, (baseRect.height * how.height) / old.height),
            },
            frame,
          );
  }
  // Back in a style placed as the first was, there is nothing more to keep.
  if (samePlace(basePlace, toPlace)) return done(rect, null);
  return done(rect, { origin: baseRect, place: basePlace, shown: rect });
}

function swappedElement(
  context: StyleVersionContext,
  clip: ElementClip,
  to: string,
  frame: Readonly<LayoutRect>,
): ElementClip {
  const options = carriedValues(context, clip.options, clip.styleId, to);
  const { rect, options: withBox } = boxAfter(context, clip, options, to, frame);
  return {
    ...clip,
    styleId: to,
    options: { ...withBox },
    transform: { ...clip.transform, rect },
  };
}

function swappedCard(context: StyleVersionContext, clip: SceneClip, to: string): SceneClip {
  return {
    ...clip,
    styleId: to,
    options: carriedValues(context, clip.options, clip.styleId, to),
  };
}

/**
 * `timeline` with the element and card clips `pick` names drawn in the style it names; `timeline`
 * itself when there are none.
 */
export function swapTimelineStyles(
  timeline: EditTimeline,
  pick: StylePick,
  context: StyleVersionContext,
): EditTimeline {
  const frame = frameOfTimeline(timeline);
  let changed = false;
  const video = timeline.video.map((track) => {
    let trackChanged = false;
    const clips = track.clips.map((clip) => {
      if (clip.kind !== 'element' && clip.kind !== 'scene') return clip;
      const to = pick(clip);
      if (to === null || to === clip.styleId) return clip;
      trackChanged = true;
      return clip.kind === 'element'
        ? swappedElement(context, clip, to, frame)
        : swappedCard(context, clip, to);
    });
    if (!trackChanged) return track;
    changed = true;
    return { ...track, clips };
  });
  return changed ? { ...timeline, video } : timeline;
}

/**
 * A thumbnail design drawn in the style `to` names for its own (null: leave it); the design
 * itself when it is not changed.
 */
export function swapThumbnailStyle(
  design: ThumbnailDesign,
  to: string | null,
  context: StyleVersionContext,
): ThumbnailDesign {
  if (to === null || to === design.styleId) return design;
  return {
    ...design,
    styleId: to,
    options: carriedValues(context, design.options, design.styleId, to),
  };
}

/**
 * The looks the project gives a card put in later, with each one `target` names a style for
 * drawn in it; `looks` itself when there are none.
 */
export function swapSceneStyles(
  looks: SceneLooks,
  target: (styleId: string) => string | null,
  context: StyleVersionContext,
): SceneLooks {
  let result: SceneLooks | null = null;
  for (const kind of SCENE_KINDS) {
    const choices = looks[kind].map((choice) => {
      const to = target(choice.styleId);
      if (to === null || to === choice.styleId) return choice;
      return {
        ...choice,
        styleId: to,
        options: carriedValues(context, choice.options, choice.styleId, to),
      };
    });
    if (choices.some((choice, index) => choice !== looks[kind][index])) {
      result ??= { ...looks };
      result[kind] = choices;
    }
  }
  return result ?? looks;
}
