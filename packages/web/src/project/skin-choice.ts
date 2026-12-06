/**
 * What the Skin menu of the top bar shows and writes. The menu is a shortcut for selecting every
 * gameplay clip not on a locked track and changing its `Skin` (or `Ignore beatmap skin`): it holds
 * no value of its own, it reads the clips and writes them as one step of the project's history,
 * the step the Inspector makes with all of them selected. Pure.
 */

import type { EditTimeline, PlayfieldLook, TimelineEdit } from '@ord/core/edit';
import { sharedValue } from './skin-gameplay.ts';

/** What the menu shows of a project's gameplay clips. */
export interface SkinChoice {
  /** The gameplay clips the menu writes: those not on a locked track. */
  readonly clips: readonly string[];
  /** Whether the project has gameplay clips and all of them are on locked tracks. */
  readonly locked: boolean;
  /** The skin of the clips; null when they differ (shown as `Mixed`) or there are none. */
  readonly skinId: string | null;
  /** Whether the clips ignore the beatmap's skin; null when some do and some do not. */
  readonly ignoreBeatmapSkin: boolean | null;
  /** Whether some gameplay clip draws the beatmap's own skin elements (none that ignores them). */
  readonly drawsBeatmapSkin: boolean;
}

/** What the menu shows of `timeline`. */
export function skinChoiceOf(timeline: Pick<EditTimeline, 'video'>): SkinChoice {
  const all = timeline.video.flatMap((track) =>
    track.clips.flatMap((clip) => (clip.kind === 'playfield' ? [{ clip, track }] : [])),
  );
  const open = all.filter(({ track }) => !track.locked).map(({ clip }) => clip);
  return {
    clips: open.map((clip) => clip.id),
    locked: all.length > 0 && open.length === 0,
    skinId: sharedValue(open.map((clip) => clip.look.skinId)),
    ignoreBeatmapSkin: sharedValue(open.map((clip) => clip.look.ignoreBeatmapSkin)),
    drawsBeatmapSkin: all.some(({ clip }) => !clip.look.ignoreBeatmapSkin),
  };
}

/** The edit the menu makes: `patch` written to every clip it covers, as one step. */
export function skinChoiceEdit(choice: SkinChoice, patch: Partial<PlayfieldLook>): TimelineEdit {
  return { op: 'setPlayfieldLook', clips: [...choice.clips], patch };
}
