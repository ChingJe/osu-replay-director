/**
 * The folder commands' target when the Style section is of clips or cards: they are drawn in the
 * folder's style in one step of the history, and shown in the style chosen while the new folder
 * dialog is open (an edit in progress that `Cancel` takes back).
 */

import type { StyledType } from '@ord/core';
import { styledClipsOf } from '@ord/core/edit';
import type { TimelineEdit } from '@ord/core/edit';
import { isDraftStyle } from '../../render/pack/installed-packs.ts';
import { carriesTo } from '../../project/style-folder-target.ts';
import type { FolderTarget } from '../../project/style-folder-target.ts';
import { swapProjectStyles } from '../../project/style-swap.ts';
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
    use: ({ start, draft }) => {
      const carries = (styleId: string): boolean => carriesTo(styleId, draft, start, isDraftStyle);
      const clips = styledClipsOf(state.committed.timeline).filter((clip) => wanted.has(clip.id));
      const plain = clips.filter((clip) => clip.styleId !== draft && !carries(clip.styleId));
      const after = (project: Parameters<typeof swapProjectStyles>[0]) =>
        swapProjectStyles(
          project,
          (clip) => (wanted.has(clip.id) && carries(clip.styleId) ? draft : null),
          () => null,
        );
      // Clips that were not in the start are put in it first (with its theme), and every clip that
      // is in the start or an earlier draft of the style then takes the draft keeping its values.
      const edits: TimelineEdit[] =
        plain.length === 0
          ? []
          : [{ op: 'setLook', clips: plain.map((clip) => clip.id), styleId: start ?? draft }];
      if (edits.length > 0) {
        void state.edit(edits, {}, after);
        return;
      }
      const next = after(state.committed);
      if (next !== state.committed) state.commit({ timeline: next.timeline }, 'Style of clips');
    },
    picture: () => monitorPicture(),
  };
}
