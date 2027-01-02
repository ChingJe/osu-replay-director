/**
 * What the `Skin` rows of the Inspector show for a selection of clips of several kinds: the clips
 * that have a skin of their own among them (a gameplay clip, a failure effect, a game sound clip,
 * an element that draws the skin's images), the skin they share (`Mixed` when they differ) and, of
 * those, the clips that have `Ignore beatmap skin` and whether they share it. Clips without a skin
 * are left out; the skin of mod icons is not part of it. Pure.
 */

import type { FrameShape, StyleRegistry } from '@ord/core';
import {
  DEFAULT_PLAYFIELD_LOOK,
  clipHasSkin,
  clipPlaces,
  clipSkinOrFallback,
  isWholeLink,
  shapeOf,
} from '@ord/core/edit';
import type { AudioClip, EditTimeline, PlayfieldLook, SkinClip, VideoClip } from '@ord/core/edit';
import { sharedValue } from './skin-gameplay.ts';

export interface SelectionSkin {
  /** The clips with a skin, all of which the `Skin` row writes. */
  readonly clips: readonly SkinClip[];
  /** The skin they share; null when they differ. */
  readonly skinId: string | null;
  /** The clips that have the switch, and their value (null when they differ); null when none has it. */
  readonly ignoreBeatmapSkin: {
    readonly clips: readonly string[];
    readonly value: boolean | null;
  } | null;
}

/**
 * The skin rows' view of `clips`, drawn in `styles`; null when none of them has a skin. A clip an
 * earlier version stored no skin for shows `fallback`'s (the one rule of `clipSkinOrFallback`).
 */
export function selectionSkinOf(
  clips: readonly (VideoClip | AudioClip)[],
  shape: FrameShape,
  styles?: StyleRegistry,
  fallback: Readonly<PlayfieldLook> = DEFAULT_PLAYFIELD_LOOK,
): SelectionSkin | null {
  const skinned = clips.filter((clip): clip is SkinClip => clipHasSkin(clip, shape, styles));
  if (skinned.length === 0) return null;
  const skins = skinned.map((clip) => ({
    clip,
    ...clipSkinOrFallback(clip, fallback, shape, styles),
  }));
  const switched = skins.flatMap(({ clip, ignoreBeatmapSkin }) =>
    ignoreBeatmapSkin === null ? [] : [{ id: clip.id, value: ignoreBeatmapSkin }],
  );
  return {
    clips: skinned,
    skinId: sharedValue(skins.map(({ skinId }) => skinId)),
    ignoreBeatmapSkin:
      switched.length === 0
        ? null
        : {
            clips: switched.map((entry) => entry.id),
            value: sharedValue(switched.map((entry) => entry.value)),
          },
  };
}

/**
 * The skin rows' view of a selection of different kinds of clip: what `selectionSkinOf` gives,
 * except when one section of the Inspector already has the rows for all of `clips` (they are all
 * playfield clips and failure effects, all game sound clips, or all elements of one style section,
 * `styled`); then null.
 */
export function acrossSkinOf(
  clips: readonly (VideoClip | AudioClip)[],
  shape: FrameShape,
  styles: StyleRegistry | undefined,
  styled: boolean,
  fallback?: Readonly<PlayfieldLook>,
): SelectionSkin | null {
  const kinds = new Set(clips.map((clip) => clip.kind));
  const own =
    [...kinds].every((kind) => kind === 'playfield' || kind === 'fail') ||
    (kinds.size === 1 && kinds.has('gameplayAudio')) ||
    (styled && kinds.size === 1 && kinds.has('element'));
  return own ? null : selectionSkinOf(clips, shape, styles, fallback);
}

/** What the `Skin` and `Ignore beatmap skin` rows of a panel show and write (see `panelSkinOf`). */
export interface PanelSkin {
  /** The clips a change is written to. */
  readonly targets: readonly string[];
  /** Their skin; null when they differ. */
  readonly skinId: string | null;
  /** The clips among them that have the switch, and its value (null when they differ); null when none has it. */
  readonly ignoreBeatmapSkin: {
    readonly clips: readonly string[];
    readonly value: boolean | null;
  } | null;
}

/**
 * The clips a row in the panel of the clips `own` stands for, `has` saying which have what it
 * writes. Clicking a linked clip selects the whole link (Alt-click only the clip), and the panel
 * shows the clip that was clicked: the row then stands for every clip of the link that has it (the
 * game sound clip with the gameplay clip; a locked clip is left out, as the menu leaves it out). In
 * any other selection it stands for `own`.
 */
export function panelTargetsOf(
  timeline: Readonly<EditTimeline>,
  selected: readonly string[],
  own: readonly string[],
  has: (clip: Readonly<VideoClip | AudioClip>) => boolean,
): string[] {
  const whole =
    selected.length > own.length &&
    own.every((id) => selected.includes(id)) &&
    isWholeLink(timeline, selected);
  if (!whole) return [...own];
  const places = clipPlaces(timeline);
  const linked = selected.filter((id) => {
    const place = places.get(id);
    return place !== undefined && has(place.clip) && (own.includes(id) || !place.track.locked);
  });
  return linked.length === 0 ? [...own] : linked;
}

/**
 * What the `Skin` and `Ignore beatmap skin` rows in the panel of the clips `own` show and write
 * (see {@link panelTargetsOf}): the skin shown is `Mixed` (null) when the clips differ.
 */
export function panelSkinOf(
  timeline: Readonly<EditTimeline>,
  selected: readonly string[],
  own: readonly string[],
  styles?: StyleRegistry,
  fallback: Readonly<PlayfieldLook> = DEFAULT_PLAYFIELD_LOOK,
): PanelSkin {
  const places = clipPlaces(timeline);
  const shape = shapeOf(timeline);
  const targets = panelTargetsOf(timeline, selected, own, (clip) =>
    clipHasSkin(clip, shape, styles),
  );
  const view = selectionSkinOf(
    targets.flatMap((id) => {
      const place = places.get(id);
      return place === undefined ? [] : [place.clip];
    }),
    shape,
    styles,
    fallback,
  );
  return {
    targets,
    skinId: view?.skinId ?? null,
    ignoreBeatmapSkin: view?.ignoreBeatmapSkin ?? null,
  };
}
