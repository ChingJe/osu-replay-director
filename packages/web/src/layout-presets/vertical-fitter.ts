import {
  verticalScenes,
  verticalTimeline,
  elementClipsOf,
  HORIZONTAL_PLAYFIELD,
} from '@ord/core/edit';
import type { LayoutRect, SceneLooks, StyleRegistry } from '@ord/core';
import type { EditTimeline, VerticalContext, VerticalElement } from '@ord/core/edit';
import { stylePlaceOf, styleDefaultBox } from '../render/hud/hud-styles.ts';
import type { SkinBoxes, SkinnedLook } from './skin-boxes.ts';

/** Makes the time line of a horizontal video fit for a vertical one, with the boxes its skins give. */
export class VerticalFitter {
  private readonly boxes: SkinBoxes;
  private readonly styles: () => StyleRegistry;

  constructor(boxes: SkinBoxes, styles: () => StyleRegistry) {
    this.boxes = boxes;
    this.styles = styles;
  }

  async prepare(timeline: Readonly<EditTimeline>): Promise<void> {
    await this.boxes.measure([...placedBySkin(elementClipsOf(timeline)).values()]);
  }

  /**
   * The horizontal `timeline`, and the looks of new cards, for a vertical project (see
   * `verticalTimeline`); null when the skins it reads were not prepared.
   */
  turn(
    timeline: Readonly<EditTimeline>,
    scenes: Readonly<SceneLooks>,
  ): { timeline: EditTimeline; scenes: SceneLooks } | null {
    const placed = new Map<string, Readonly<LayoutRect> | null>();
    for (const [id, look] of placedBySkin(elementClipsOf(timeline))) {
      const box = this.boxes.boxOf(look);
      if (box === undefined) return null;
      placed.set(id, box);
    }
    const context = this.context((clip) => placed.get(clip.id) ?? null);
    return {
      timeline: verticalTimeline(timeline, context),
      scenes: verticalScenes(scenes, context.styles),
    };
  }

  private context(
    skinBoxOf: (clip: VerticalElement) => Readonly<LayoutRect> | null,
  ): VerticalContext {
    return {
      styles: this.styles(),
      placeOf: stylePlaceOf,
      boxOf: (clip) => styleDefaultBox(clip, 'horizontal') ?? skinBoxOf(clip),
      verticalBoxOf: (clip) => styleDefaultBox(clip, 'vertical'),
      playfield: HORIZONTAL_PLAYFIELD,
    };
  }
}

/** The clips with no box of their own that only their skin places, by id. */
function placedBySkin<T extends SkinnedLook & VerticalElement>(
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
