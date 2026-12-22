/**
 * The folder commands' target when the Style section is of clips or cards: they are drawn in the
 * folder's style in one step of the history, and shown in the style chosen while the new folder
 * dialog is open (an edit in progress that `Cancel` takes back).
 */

import type { StyledType } from '@ord/core';
import { styledClipsOf } from '@ord/core/edit';
import { isDraftStyle } from '../../render/pack/installed-packs.ts';
import { refuseLockedTrack } from '../../project/locked-track.ts';
import { carriesTo, planFolderUse } from '../../project/style-folder-target.ts';
import type { FolderTarget } from '../../project/style-folder-target.ts';
import type { StudioProject } from '../../project/project.ts';
import { swapClipStyles } from '../../project/style-swap.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { monitorPicture } from './monitor-picture.ts';

/** The folder target of the clips or cards `ids` (all of `type`) of the project `state` holds. */
export function clipFolderTarget(
  state: StudioState,
  ids: readonly string[],
  type: StyledType,
): FolderTarget {
  const wanted = new Set(ids);
  return {
    type,
    preview: (styleId) => {
      if (styleId === null) void state.cancel();
      else void state.previewEdit({ op: 'setLook', clips: [...ids], styleId });
    },
    use: (change) => {
      const { start, draft } = change;
      const timeline = state.committed.timeline;
      const clips = styledClipsOf(timeline).filter((clip) => wanted.has(clip.id));
      // A clip on a locked track is not changed, and neither is any other (as for any change of look).
      const styled = new Set(clips.map((clip) => clip.id));
      const refused = refuseLockedTrack(
        timeline,
        (track) => track.clips.some((clip) => styled.has(clip.id)),
        'A track of these clips is locked',
      );
      if (refused !== null) return refused;
      const carries = (styleId: string): boolean => carriesTo(styleId, draft, start, isDraftStyle);
      const after = (project: StudioProject) =>
        swapClipStyles(project, wanted, (styleId) => (carries(styleId) ? draft : null));
      // Clips that are to be put in the start first take its theme; every clip in the start or in
      // an earlier draft of the style then takes the draft keeping its values.
      const first = clips.filter(
        (clip) => planFolderUse(clip.styleId, change, isDraftStyle).look !== null,
      );
      if (first.length > 0) {
        const outcome = state.edit(
          [{ op: 'setLook', clips: first.map((clip) => clip.id), styleId: start ?? draft }],
          {},
          after,
        );
        return outcome.ok ? null : outcome.reason;
      }
      const next = after(state.committed);
      if (next === state.committed) return null;
      const made = state.commit({ timeline: next.timeline }, 'Style of clips');
      return made.ok ? null : made.reason;
    },
    picture: () => monitorPicture(),
  };
}
