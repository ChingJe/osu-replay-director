import { DEFAULT_SKIN_ID, sameData, skinByName } from '@ord/core';
import type { LayoutPresetParts, LayoutRect, SceneLooks, SkinInfo, StyleRegistry } from '@ord/core';
import {
  BACKDROP_TRACK,
  HORIZONTAL_PLAYFIELD,
  elementClipsOf,
  primaryPlayfieldLook,
  savedElementClips,
  shapeOf,
  shrunkScenes,
  shrunkTimeline,
  shrunkTracks,
  withHorizontalPicture,
  withSkinFallback,
  withSkinIds,
  withoutAdded,
  withoutHorizontalPicture,
} from '@ord/core/edit';
import type {
  EditTimeline,
  LayoutPresetTracks,
  ShrinkContext,
  ShrinkableElement,
} from '@ord/core/edit';
import { isShrunkFor } from '../project/look-fit.ts';
import type { FittedParts, ShapedParts } from '../project/look-fit.ts';
import { stylePlaceOf, styleDefaultBox } from '../render/hud/hud-styles.ts';
import { skinFromParts } from './layout-preset-look.ts';
import type { SkinBoxes, SkinnedLook } from './skin-boxes.ts';

export class PresetFitter {
  private readonly boxes: SkinBoxes;
  private readonly styles: () => StyleRegistry;

  constructor(boxes: SkinBoxes, styles: () => StyleRegistry) {
    this.boxes = boxes;
    this.styles = styles;
  }

  async prepare(
    preset: ShapedParts,
    timeline: Readonly<EditTimeline>,
    skins: readonly SkinInfo[],
  ): Promise<void> {
    if (!isShrunkFor(preset, timeline)) return;
    await this.boxes.measure([...this.skinPlaced(preset.parts, timeline, skins).values()]);
  }

  /** Null when the skins it reads were not prepared. */
  partsFor(
    preset: ShapedParts,
    timeline: Readonly<EditTimeline>,
    skins: readonly SkinInfo[],
  ): FittedParts | null {
    const { parts } = preset;
    if (!isShrunkFor(preset, timeline)) {
      return { parts, unreadSkins: [], unplaced: new Set() };
    }
    const placed = this.placedBySkins(this.skinPlaced(parts, timeline, skins), skins);
    if (placed === null) return null;
    const { context } = placed;
    return {
      parts: {
        ...parts,
        ...(parts.tracks === undefined ? {} : { tracks: shrunkTracks(parts.tracks, context) }),
        ...(parts.scenes === undefined
          ? {}
          : { scenes: shrunkScenes(parts.scenes, context.styles) }),
      },
      unreadSkins: placed.unreadSkins,
      unplaced: placed.unplaced,
    };
  }

  async prepareTimeline(timeline: Readonly<EditTimeline>): Promise<void> {
    await this.boxes.measure([...this.skinPlacedOn(timeline).values()]);
  }

  /** The horizontal `timeline`, and the looks of new cards, for a vertical project; null when the skins it reads were not prepared. */
  shrunk(
    timeline: Readonly<EditTimeline>,
    scenes: Readonly<SceneLooks>,
    skins: readonly SkinInfo[],
  ): { timeline: EditTimeline; scenes: SceneLooks; unreadSkins: readonly string[] } | null {
    const placed = this.placedBySkins(this.skinPlacedOn(timeline), skins);
    if (placed === null) return null;
    const { context, unreadSkins } = placed;
    return {
      timeline: shrunkTimeline(timeline, context) as EditTimeline,
      scenes: shrunkScenes(scenes, context.styles),
      unreadSkins,
    };
  }

  private placedBySkins(
    looks: ReadonlyMap<string, SkinnedLook>,
    skins: readonly SkinInfo[],
  ): { context: ShrinkContext; unreadSkins: string[]; unplaced: Set<string> } | null {
    const placed = new Map<string, Readonly<LayoutRect> | null>();
    const unread = new Set<string>();
    const unplaced = new Set<string>();
    for (const [id, look] of looks) {
      const box = this.boxes.boxOf(look);
      if (box === undefined) return null;
      placed.set(id, box);
      if (this.boxes.isUnread(look)) {
        unread.add(look.skinId ?? DEFAULT_SKIN_ID);
        unplaced.add(id);
      }
    }
    return {
      context: this.context((clip) => placed.get(clip.id) ?? null),
      unreadSkins: [...unread].map((id) => skins.find((skin) => skin.id === id)?.name ?? id),
      unplaced,
    };
  }

  withPictures(
    tracks: Readonly<LayoutPresetTracks> | undefined,
    timeline: Readonly<EditTimeline>,
  ): Readonly<EditTimeline> {
    if (tracks === undefined || shapeOf(timeline) === 'horizontal') return timeline;
    const given = tracks.video.map(({ id }) => id);
    const placed =
      tracks.horizontalPicture === true
        ? withHorizontalPicture(
            withoutAdded(timeline, new Set([...given, BACKDROP_TRACK])),
            this.context(() => null),
          )
        : withoutHorizontalPicture(timeline, HORIZONTAL_PLAYFIELD, new Set(given));
    return sameData(placed, timeline) ? timeline : placed;
  }

  private context(
    skinBoxOf: (clip: ShrinkableElement) => Readonly<LayoutRect> | null,
  ): ShrinkContext {
    return {
      styles: this.styles(),
      placeOf: stylePlaceOf,
      boxOf: (clip) => styleDefaultBox(clip, 'horizontal') ?? skinBoxOf(clip),
      verticalBoxOf: (clip) => styleDefaultBox(clip, 'vertical'),
      playfield: HORIZONTAL_PLAYFIELD,
    };
  }

  private skinPlaced(
    parts: Readonly<LayoutPresetParts>,
    timeline: Readonly<EditTimeline>,
    skins: readonly SkinInfo[],
  ): Map<string, SkinnedLook> {
    if (parts.tracks === undefined) return new Map();
    const styles = this.styles();
    const { skinId, ignoreBeatmapSkin } =
      skinFromParts(parts, skins)?.skin.seed.look ?? primaryPlayfieldLook(timeline);
    const named = withSkinIds(parts.tracks, (name) => skinByName(skins, name)?.id ?? null, styles);
    const tracks = withSkinFallback(named.tracks, { skinId, ignoreBeatmapSkin }, styles);
    return placedBySkin(savedElementClips(tracks));
  }

  private skinPlacedOn(timeline: Readonly<EditTimeline>): Map<string, SkinnedLook> {
    return placedBySkin(elementClipsOf(timeline));
  }
}

/** The clips with no box of their own that only their skin places, by id. */
function placedBySkin<T extends SkinnedLook & ShrinkableElement>(
  clips: readonly T[],
): Map<string, SkinnedLook> {
  return new Map(
    clips
      .filter(
        (clip) => clip.transform.rect === null && styleDefaultBox(clip, 'horizontal') === null,
      )
      .map((clip) => [clip.id, clip]),
  );
}
