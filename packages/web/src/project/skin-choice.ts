/**
 * What the Skin menu of the top bar shows and writes. The menu shows the skin of the gameplay clips
 * not on a locked track, and writes every clip that has a `Skin` (gameplay clips, failure effects,
 * game sound clips and the elements that draw the skin's images). It also takes the clips and the
 * thumbnail that already draw `Mod icons` of a skin to the same one; clips on `Text badges` stay.
 * All of it is one step of the project's history. It holds no value of its own. Pure.
 */

import { clipReadsModIcons, withThumbnailSkin } from '@ord/core';
import type { StyleRegistry } from '@ord/core';
import { clipHasSkin, primaryPlayfieldLook } from '@ord/core/edit';
import type { EditTimeline, TimelineEdit } from '@ord/core/edit';
import type { StudioProject } from './project.ts';
import { sharedValue } from './skin-gameplay.ts';
import { selectionSkinOf } from './skin-selection.ts';

/** What the menu shows of a project's gameplay clips. */
export interface SkinChoice {
  /** The gameplay clips the menu shows: those not on a locked track. */
  readonly clips: readonly string[];
  /** Every clip with a `Skin` the menu writes, not on a locked track (the gameplay clips among them). */
  readonly skinClips: readonly string[];
  /** The element and card clips on `Mod icons` of a skin that the menu takes to the same skin. */
  readonly iconClips: readonly string[];
  /** Whether the project has gameplay clips and all of them are on locked tracks. */
  readonly locked: boolean;
  /** The skin of the clips; null when they differ (shown as `Mixed`) or there are none. */
  readonly skinId: string | null;
  /** Whether every clip the menu writes that has the switch ignores the beatmap's skin; null when some do and some do not. */
  readonly ignoreBeatmapSkin: boolean | null;
  /** Whether some gameplay clip draws the beatmap's own skin elements (none that ignores them). */
  readonly drawsBeatmapSkin: boolean;
}

/** What the menu changes: the skin, or whether the beatmap's skin elements are left out. */
export interface SkinChoicePatch {
  readonly skinId?: string;
  readonly ignoreBeatmapSkin?: boolean;
}

/** What the menu shows of `timeline`; `styles` tells which elements draw the skin or the mod icons. */
export function skinChoiceOf(
  timeline: Pick<EditTimeline, 'video' | 'audio'>,
  styles: StyleRegistry,
): SkinChoice {
  const all = timeline.video.flatMap((track) =>
    track.clips.flatMap((clip) => (clip.kind === 'playfield' ? [{ clip, track }] : [])),
  );
  const open = all.filter(({ track }) => !track.locked).map(({ clip }) => clip);
  const unlocked = [...timeline.video, ...timeline.audio].filter((track) => !track.locked);
  const clips = unlocked.flatMap((track) => track.clips as readonly (typeof track.clips)[number][]);
  const skinClips = clips.filter((clip) => clipHasSkin(clip, styles)).map((clip) => clip.id);
  const skinned = new Set(skinClips);
  // The skin shown is the gameplay clips'; the switch is shown over every clip that is written and has it.
  const switches = selectionSkinOf(
    clips.filter((clip) => skinned.has(clip.id)),
    styles,
    primaryPlayfieldLook(timeline),
  )?.ignoreBeatmapSkin;
  return {
    clips: open.map((clip) => clip.id),
    skinClips,
    iconClips: clips
      .filter(
        (clip) =>
          (clip.kind === 'element' || clip.kind === 'scene') &&
          clip.skinId !== undefined &&
          !skinned.has(clip.id) &&
          clipReadsModIcons(styles, {
            type: clip.kind === 'scene' ? clip.scene : clip.type,
            styleId: clip.styleId,
          }),
      )
      .map((clip) => clip.id),
    locked: all.length > 0 && open.length === 0,
    skinId: sharedValue(open.map((clip) => clip.look.skinId)),
    ignoreBeatmapSkin: switches?.value ?? null,
    drawsBeatmapSkin: all.some(({ clip }) => !clip.look.ignoreBeatmapSkin),
  };
}

/** The step the menu makes: the edits, and what of the project besides the time line they change. */
export interface SkinChoiceChange {
  readonly edits: readonly TimelineEdit[];
  readonly also: Partial<StudioProject>;
}

/**
 * The change the menu makes for `patch`: the skin (or the switch) written to every clip with a
 * `Skin`; with a skin, the clips and the thumbnail on a skin's mod icons take it too.
 */
export function skinChoiceEdit(
  choice: SkinChoice,
  patch: SkinChoicePatch,
  thumbnail: StudioProject['thumbnail'],
): SkinChoiceChange {
  const edits: TimelineEdit[] = [{ op: 'setClipSkin', clips: [...choice.skinClips], ...patch }];
  const { skinId } = patch;
  if (skinId === undefined) return { edits, also: {} };
  if (choice.iconClips.length > 0) {
    edits.push({ op: 'setModIcons', clips: [...choice.iconClips], skinId });
  }
  return {
    edits,
    also: thumbnail.skinId === undefined ? {} : { thumbnail: withThumbnailSkin(thumbnail, skinId) },
  };
}
