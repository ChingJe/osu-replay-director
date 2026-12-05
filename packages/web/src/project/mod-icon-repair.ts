/**
 * Clips whose mod icons are of a skin the library no longer has (it was deleted, or the id is
 * not one this library knows): they go back to text badges, as one step of the history the user
 * can undo, with a warning.
 */

import type { SkinInfo } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import type { ToastKind } from '../messages.ts';
import type { StudioState } from './studio-state.ts';

/** The element and card clips of `timeline` whose `skinId` is none of `known`, and those ids. */
function clipsWithMissingSkin(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  known: ReadonlySet<string>,
): { clips: string[]; skins: string[] } {
  const clips: string[] = [];
  const skins = new Set<string>();
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element' && clip.kind !== 'scene') continue;
      if (clip.skinId === undefined || known.has(clip.skinId)) continue;
      clips.push(clip.id);
      skins.add(clip.skinId);
    }
  }
  return { clips, skins: [...skins] };
}

/** `timeline` with the choice of mod icons taken off the clips in `ids`. */
function withoutSkins(timeline: EditTimeline, ids: ReadonlySet<string>): EditTimeline {
  return {
    ...timeline,
    video: timeline.video.map((track) =>
      track.clips.some((clip) => ids.has(clip.id))
        ? {
            ...track,
            clips: track.clips.map((clip) => {
              if (!ids.has(clip.id) || (clip.kind !== 'element' && clip.kind !== 'scene')) {
                return clip;
              }
              const { skinId: _skin, ...rest } = clip;
              return rest;
            }),
          }
        : track,
    ),
  };
}

/**
 * Takes the mod icons of the clips of `state` whose skin is not in `skins` back to text badges, in
 * one step the user can undo, and says so. It is a commit like the playfield's skin repair, so a
 * clip on a locked track is put right too: the lock is the user's guard against edits, not
 * against the library having lost a skin. Nothing when no clip is in that case. Gives whether it
 * changed anything.
 */
export function repairMissingModIconSkins(
  state: StudioState,
  skins: readonly SkinInfo[],
  toast: (message: string, kind?: ToastKind) => void,
): boolean {
  const { clips } = clipsWithMissingSkin(state.timeline, new Set(skins.map((skin) => skin.id)));
  if (clips.length === 0) return false;
  state.commit(
    { timeline: withoutSkins(state.timeline, new Set(clips)) },
    clips.length === 1
      ? 'Mod icons of a clip back to text badges'
      : 'Mod icons back to text badges',
  );
  // The skin is gone from the library, so its name is not known: only that it is not there.
  toast(
    `The skin of the mod icons of ${clips.length === 1 ? 'a clip' : `${clips.length} clips`} is not in the library: text badges are used`,
    'warning',
  );
  return true;
}

/**
 * The repair when a studio opens: once the library's skins are listed. A list that cannot be read
 * says nothing about the skins, so nothing is changed or said then.
 */
export async function repairModIconSkinsAtOpen(
  state: StudioState,
  listSkins: () => Promise<readonly SkinInfo[]>,
  toast: (message: string, kind?: ToastKind) => void,
): Promise<boolean> {
  const skins = await listSkins().catch((): null => null);
  return skins === null ? false : repairMissingModIconSkins(state, skins, toast);
}
