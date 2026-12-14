/**
 * What the compositor draws a beatmap's storyboard with: the view of each part (and skin) of it,
 * and the schedule of when its trigger groups fire in the play.
 */

import { TriggerSchedule } from '@ord/core';
import type { StoryboardPart } from '@ord/core';
import type { ClipLayer, PlayFacts } from '@ord/core/edit';
import { StoryboardView } from '../../render/storyboard/storyboard-view.ts';
import type {
  StoryboardPictures,
  StoryboardSkin,
  StoryboardSource,
} from '../../render/storyboard/storyboard-source.ts';

type StoryboardLayer = Extract<ClipLayer, { kind: 'storyboard' }>;

/** A view of a part of the storyboard and the pictures it draws. */
export interface StoryboardDrawing {
  readonly view: StoryboardView;
  readonly pictures: StoryboardPictures;
}

export class StoryboardViews {
  /**
   * The view of each part of the storyboard, for each skin its pictures are looked up in, and the
   * pictures it draws; made on the first clip of that part and skin.
   */
  private readonly views = new Map<string, StoryboardDrawing>();
  /** When the trigger groups fire in the play; made on the first frame that asks. */
  private triggers: {
    readonly of: object | undefined;
    readonly schedule: TriggerSchedule | null;
  } | null = null;

  /**
   * The view of the part of the storyboard `layer` draws, made when first asked for; null without
   * a storyboard. The pictures are looked up in the clip's skin first when the storyboard asks for
   * the skin's pictures (`UseSkinSprites`), otherwise in the beatmap's own files alone.
   */
  of(source: StoryboardSource | null, layer: StoryboardLayer): StoryboardDrawing | null {
    if (source === null) return null;
    const part: StoryboardPart = layer.part ?? 'back';
    const skin: StoryboardSkin | null =
      source.contents.skinSprites === true ? (layer.skin ?? null) : null;
    const key = JSON.stringify([part, skin?.skinId ?? null, skin?.ignoreBeatmapSkin ?? null]);
    let found = this.views.get(key);
    if (found === undefined) {
      const pictures = source.pictures(skin);
      found = { view: new StoryboardView(source.storyboard, pictures, part), pictures };
      this.views.set(key, found);
    }
    return found;
  }

  /** When the trigger groups fire in the play of `facts`; undefined when the play gives none. */
  schedule(
    facts: Pick<PlayFacts, 'storyboardTriggers' | 'storyboardFailing'>,
  ): TriggerSchedule | undefined {
    if (this.triggers === null || this.triggers.of !== facts.storyboardTriggers) {
      const events = facts.storyboardTriggers;
      this.triggers = {
        of: events,
        schedule:
          events === undefined ? null : new TriggerSchedule(events, facts.storyboardFailing),
      };
    }
    return this.triggers.schedule ?? undefined;
  }

  /** The views' sprites only; the pictures belong to the storyboard source. */
  destroy(): void {
    for (const { view } of this.views.values()) view.destroy();
    this.views.clear();
  }
}
