/**
 * Clips and the thumbnail whose mod icons are of a skin the library no longer has (it was
 * deleted, or the id is not one this library knows): they go back to text badges, as one step of the history the user
 * can undo, with a warning.
 */

import { clipDrawsSkin, withThumbnailSkin } from '@ord/core';
import type { SceneChoice, SkinInfo, StyleRegistry } from '@ord/core';
import { currentStyles } from '../render/pack/installed-packs.ts';
import type { EditTimeline } from '@ord/core/edit';
import type { ProjectScenes } from '../playback/video-look.ts';
import type { ToastKind } from '../messages.ts';
import { LaterEdit } from './later-edit.ts';
import type { StudioState } from './studio-state.ts';

/**
 * The element and card clips of `timeline` whose `skinId` is none of `known`, and those ids. An
 * element that draws the skin's images has a skin of its own (the skin repair gives it the default
 * skin), not mod icons.
 */
function clipsWithMissingSkin(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  known: ReadonlySet<string>,
  styles: StyleRegistry,
): { clips: string[]; skins: string[] } {
  const clips: string[] = [];
  const skins = new Set<string>();
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element' && clip.kind !== 'scene') continue;
      if (clip.skinId === undefined || known.has(clip.skinId)) continue;
      if (clip.kind === 'element' && clipDrawsSkin(styles, clip)) continue;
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
 * `scenes` (the looks new cards start with) without the skin of any look whose skin is none of
 * `known`; null when there is none.
 */
function withoutLostSceneSkins(
  scenes: Readonly<ProjectScenes>,
  known: ReadonlySet<string>,
): ProjectScenes | null {
  let lost = false;
  const result = Object.fromEntries(
    (Object.entries(scenes) as [string, readonly SceneChoice[]][]).map(([kind, looks]) => [
      kind,
      looks.map((look) => {
        if (look.skinId === undefined || known.has(look.skinId)) return look;
        lost = true;
        const { skinId: _skin, ...rest } = look;
        return rest;
      }),
    ]),
  ) as unknown as ProjectScenes;
  return lost ? result : null;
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
  const known = new Set(skins.map((skin) => skin.id));
  const { clips } = clipsWithMissingSkin(state.timeline, known, currentStyles());
  const { thumbnail, scenes } = state.project;
  const thumbnailLost = thumbnail.skinId !== undefined && !known.has(thumbnail.skinId);
  const lostLooks = withoutLostSceneSkins(scenes, known);
  if (clips.length === 0 && !thumbnailLost && lostLooks === null) return false;
  const made = state.commit(
    {
      ...(clips.length > 0 ? { timeline: withoutSkins(state.timeline, new Set(clips)) } : {}),
      ...(thumbnailLost ? { thumbnail: withThumbnailSkin(thumbnail, null) } : {}),
      ...(lostLooks === null ? {} : { scenes: lostLooks }),
    },
    clips.length === 1 && !thumbnailLost && lostLooks === null
      ? 'Mod icons of a clip back to text badges'
      : 'Mod icons back to text badges',
  );
  if (!made.ok) return false;
  // The skin is gone from the library, so its name is not known: only that it is not there.
  const lost = [
    ...(clips.length === 0 ? [] : [clips.length === 1 ? 'a clip' : `${clips.length} clips`]),
    ...(thumbnailLost ? ['the thumbnail'] : []),
    ...(lostLooks === null ? [] : ['the cards added later']),
  ].join(' and ');
  toast(
    `The skin of the mod icons of ${lost} is not in the library: text badges are used`,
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
  // The studio may have been left, or a drag begun, while the skins were listed.
  const ready = await new LaterEdit(state).ready();
  return skins === null || ready !== 'here'
    ? false
    : repairMissingModIconSkins(state, skins, toast);
}
