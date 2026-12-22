/**
 * A layout preset as a project of either shape takes it. In a project of its own shape it is taken
 * as it is. A horizontal one in a vertical project is made smaller and put in the middle (see
 * core's `shrunkTracks`); its file does not change. A vertical one fits no horizontal project.
 */

import { DEFAULT_SKIN_ID, sameData, shapeOfLayoutPreset, skinByName } from '@ord/core';
import type {
  LayoutPreset,
  LayoutPresetParts,
  LayoutRect,
  SkinInfo,
  StyleRegistry,
} from '@ord/core';
import {
  primaryPlayfieldLook,
  savedElementClips,
  shapeOf,
  shrunkScenes,
  shrunkTracks,
  withHorizontalPicture,
  withSkinFallback,
  withSkinIds,
  withoutHorizontalPicture,
} from '@ord/core/edit';
import type {
  EditTimeline,
  LayoutPresetTracks,
  ShrinkContext,
  ShrinkableElement,
} from '@ord/core/edit';
import { stylePlaceOf, styleDefaultBox } from '../render/hud/hud-styles.ts';
import { computeLayout, playfieldBox } from '../render/layout.ts';
import { skinFromParts } from './layout-preset-look.ts';
import type { SkinBoxes, SkinnedLook } from './skin-boxes.ts';

/** What of a layout preset is applied: its shape and the parts chosen of it. */
export type ShapedParts = Pick<LayoutPreset, 'shape' | 'parts'>;

/** The parts of a layout preset as a project takes them. */
export interface FittedParts {
  readonly parts: LayoutPresetParts;
  /** The names of the skins that place elements of it and could not be read: those elements have no box. */
  readonly unreadSkins: readonly string[];
}

/** What the user is told of skins that could not be read when a layout preset was applied. */
export function unreadSkinNotes({ unreadSkins }: FittedParts): string[] {
  return unreadSkins.map(
    (name) => `the skin “${name}” could not be read, so its elements were not scaled down`,
  );
}

/** Whether `preset` is made smaller for a project of `timeline`. */
export function isShrunkFor(
  preset: Pick<LayoutPreset, 'shape'>,
  timeline: Readonly<Pick<EditTimeline, 'shape'>>,
): boolean {
  return shapeOfLayoutPreset(preset) === 'horizontal' && shapeOf(timeline) === 'vertical';
}

/** Why `preset` cannot be applied to a project of `timeline`; null when it can. */
export function misfitOf(
  preset: Pick<LayoutPreset, 'shape'>,
  timeline: Readonly<Pick<EditTimeline, 'shape'>>,
): string | null {
  return shapeOfLayoutPreset(preset) === 'vertical' && shapeOf(timeline) === 'horizontal'
    ? 'This layout preset is for vertical (9:16) videos, and this project is horizontal.'
    : null;
}

const PLAYFIELD = playfieldBox(computeLayout(1920, 1080));

export class PresetFitter {
  private readonly boxes: SkinBoxes;
  private readonly styles: () => StyleRegistry;

  constructor(boxes: SkinBoxes, styles: () => StyleRegistry) {
    this.boxes = boxes;
    this.styles = styles;
  }

  /** Reads what `partsFor` needs of the skins of `preset`. */
  async prepare(
    preset: ShapedParts,
    timeline: Readonly<EditTimeline>,
    skins: readonly SkinInfo[],
  ): Promise<void> {
    if (!isShrunkFor(preset, timeline)) return;
    await this.boxes.measure([...this.skinPlaced(preset.parts, timeline, skins).values()]);
  }

  /**
   * `preset` as the project of `timeline` takes it, with its own parts when they need no change;
   * null when the skins it reads were not prepared.
   */
  partsFor(
    preset: ShapedParts,
    timeline: Readonly<EditTimeline>,
    skins: readonly SkinInfo[],
  ): FittedParts | null {
    const { parts } = preset;
    if (!isShrunkFor(preset, timeline)) return { parts, unreadSkins: [] };
    const looks = this.skinPlaced(parts, timeline, skins);
    const placed = new Map<string, Readonly<LayoutRect> | null>();
    const unread = new Set<string>();
    for (const [id, look] of looks) {
      const box = this.boxes.boxOf(look);
      if (box === undefined) return null;
      placed.set(id, box);
      if (this.boxes.isUnread(look)) unread.add(look.skinId ?? DEFAULT_SKIN_ID);
    }
    const context = this.context((clip) => placed.get(clip.id) ?? null);
    return {
      parts: {
        ...parts,
        ...(parts.tracks === undefined ? {} : { tracks: shrunkTracks(parts.tracks, context) }),
        ...(parts.scenes === undefined
          ? {}
          : { scenes: shrunkScenes(parts.scenes, context.styles) }),
      },
      unreadSkins: [...unread].map((id) => skins.find((skin) => skin.id === id)?.name ?? id),
    };
  }

  /**
   * `timeline`, to which `tracks` were applied, with what no layout preset keeps where
   * it belongs: the backgrounds and the failure effect in the middle with a blurred picture behind,
   * or over the whole vertical frame again.
   */
  withPictures(
    tracks: Readonly<LayoutPresetTracks> | undefined,
    timeline: Readonly<EditTimeline>,
  ): Readonly<EditTimeline> {
    if (tracks === undefined || shapeOf(timeline) === 'horizontal') return timeline;
    const placed =
      tracks.horizontalPicture === true
        ? withHorizontalPicture(
            timeline,
            this.context(() => null),
          )
        : withoutHorizontalPicture(timeline, PLAYFIELD, new Set(tracks.video.map(({ id }) => id)));
    return sameData(placed, timeline) ? timeline : placed;
  }

  private context(
    skinBoxOf: (clip: ShrinkableElement) => Readonly<LayoutRect> | null,
  ): ShrinkContext {
    return {
      styles: this.styles(),
      placeOf: stylePlaceOf,
      boxOf: (clip) => styleDefaultBox(clip, 'horizontal') ?? skinBoxOf(clip),
      playfield: PLAYFIELD,
    };
  }

  /** The saved clips a skin places, by id, with the skin each is drawn with in the project of `timeline`. */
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
    return new Map(
      savedElementClips(tracks)
        .filter(
          (clip) => clip.transform.rect === null && styleDefaultBox(clip, 'horizontal') === null,
        )
        .map((clip) => [clip.id, clip]),
    );
  }
}
