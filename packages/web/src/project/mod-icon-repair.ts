/**
 * Clips whose mod icons are of a skin the library no longer has (it was deleted, or the id is
 * not one this library knows): they go back to text badges, as one step of the history the user
 * can undo, with a warning.
 */

import { parseLibraryId } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import type { ToastKind } from '../messages.ts';
import type { StudioState } from './studio-state.ts';

/** The element and card clips of `timeline` whose `skinId` is none of `known`, and those ids. */
export function clipsWithMissingSkin(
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

/** How a skin is named to the user when the library has none: its name in the folder it came from. */
function nameOf(skinId: string): string {
  return parseLibraryId(skinId)?.id ?? skinId;
}

/**
 * Takes the mod icons of the clips of `state` whose skin is not in `skins` back to text badges, in
 * one step, and says so. Nothing when no clip is in that case. Gives whether it changed anything.
 */
export function repairMissingModIconSkins(
  state: StudioState,
  skins: readonly SkinInfo[],
  toast: (message: string, kind?: ToastKind) => void,
): boolean {
  const { clips, skins: missing } = clipsWithMissingSkin(
    state.timeline,
    new Set(skins.map((skin) => skin.id)),
  );
  if (clips.length === 0) return false;
  if (!state.edit({ op: 'setModIcons', clips, skinId: null }).ok) return false;
  const names = missing.map((id) => `“${nameOf(id)}”`).join(', ');
  toast(
    `The skin of the mod icons of ${clips.length === 1 ? 'a clip' : `${clips.length} clips`} is not in the library (${names}): text badges are used`,
    'warning',
  );
  return true;
}
