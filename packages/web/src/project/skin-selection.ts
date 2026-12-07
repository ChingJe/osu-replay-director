/**
 * What the `Skin` rows of the Inspector show for a selection of clips of several kinds: the clips
 * that have a skin of their own among them (a gameplay clip, a failure effect, a game sound clip,
 * an element that draws the skin's images), the skin they share (`Mixed` when they differ) and, of
 * those, the clips that have `Ignore beatmap skin` and whether they share it. Clips without a skin
 * are left out; the skin of mod icons is not part of it. Pure.
 */

import type { StyleRegistry } from '@ord/core';
import {
  DEFAULT_PLAYFIELD_LOOK,
  clipHasSkin,
  clipPlaces,
  clipSkinOrFallback,
  isWholeLink,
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
  styles?: StyleRegistry,
  fallback: Readonly<PlayfieldLook> = DEFAULT_PLAYFIELD_LOOK,
): SelectionSkin | null {
  const skinned = clips.filter((clip): clip is SkinClip => clipHasSkin(clip, styles));
  if (skinned.length === 0) return null;
  const skins = skinned.map((clip) => ({ clip, ...clipSkinOrFallback(clip, fallback, styles) }));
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
  styles: StyleRegistry | undefined,
  styled: boolean,
  fallback?: Readonly<PlayfieldLook>,
): SelectionSkin | null {
  const kinds = new Set(clips.map((clip) => clip.kind));
  const own =
    [...kinds].every((kind) => kind === 'playfield' || kind === 'fail') ||
    (kinds.size === 1 && kinds.has('gameplayAudio')) ||
    (styled && kinds.size === 1 && kinds.has('element'));
  return own ? null : selectionSkinOf(clips, styles, fallback);
}

/**
 * What the `Skin` and `Ignore beatmap skin` rows in the panel of the clips `own` show and write.
 * Clicking a linked clip selects the whole link (Alt-click only the clip), and the panel shows the
 * clip that was clicked: the rows then stand for every clip of the link that has a skin (the game
 * sound clip with the gameplay clip; a locked clip is left out, as the menu leaves it out), so the
 * skin shown is `Mixed` (null) when they differ and a change is written to each. In any other
 * selection they stand for `own`.
 */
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

/** The rows' view of the panel of `own` with `selected` selected in `timeline` (see `PanelSkin`). */
export function panelSkinOf(
  timeline: Readonly<EditTimeline>,
  selected: readonly string[],
  own: readonly string[],
  styles?: StyleRegistry,
  fallback: Readonly<PlayfieldLook> = DEFAULT_PLAYFIELD_LOOK,
): PanelSkin {
  const places = clipPlaces(timeline);
  const whole =
    selected.length > own.length &&
    own.every((id) => selected.includes(id)) &&
    isWholeLink(timeline, selected);
  const linked = whole
    ? selected.filter((id) => {
        const place = places.get(id);
        return (
          place !== undefined &&
          clipHasSkin(place.clip, styles) &&
          (own.includes(id) || !place.track.locked)
        );
      })
    : [];
  const targets = linked.length === 0 ? [...own] : linked;
  const view = selectionSkinOf(
    targets.flatMap((id) => {
      const place = places.get(id);
      return place === undefined ? [] : [place.clip];
    }),
    styles,
    fallback,
  );
  return {
    targets,
    skinId: view?.skinId ?? null,
    ignoreBeatmapSkin: view?.ignoreBeatmapSkin ?? null,
  };
}
