/**
 * The steps the person takes on a look folder that change the project as steps of its history:
 * `Apply folder changes`. A new version of a folder that arrives by
 * itself is no step (see `project/style-link-apply.ts`); these are the person's own, so they
 * refuse a locked track and `Undo` takes each back in one go.
 */

import { sameData } from '@ord/core';
import type { StyleFolderState } from '@ord/core';
import { followLook } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { lookInput, lookPlanOf } from '../project/look-plan.ts';
import type { StyleLinks } from '../project/style-links.ts';
import type { StudioState } from '../project/studio-state.ts';
import { installedPacks } from '../render/pack/installed-packs.ts';

const packOf = (id: string) => installedPacks().find((pack) => pack.manifest.id === id);

/**
 * The reason a change of the time line is refused: a locked track would change (its clips, or
 * the track itself going), else null.
 */
function lockedChange(before: EditTimeline, after: EditTimeline): string | null {
  for (const track of before.video) {
    if (!track.locked) continue;
    const now = after.video.find((candidate) => candidate.id === track.id);
    if (now === undefined || !sameData(now, track)) return 'A track of the look is locked';
  }
  return null;
}

/**
 * `Apply folder changes`: every clip, card and thumbnail of the link takes the values the version
 * shown gives, the person's changes given up, and a track the folder has that the project lacks
 * is put back; one step. The reason when it is refused (a locked track), else null.
 */
export function applyFolderChanges(
  links: StyleLinks,
  state: StudioState,
  folder: StyleFolderState,
): string | null {
  const latest = links.states().find((known) => known.link === folder.link) ?? folder;
  const plan = lookPlanOf(latest, packOf);
  if (plan === null) return 'The folder could not be read. Try again.';
  const { project } = followLook(state.committed, lookInput(plan, 'replace', state));
  if (project === state.committed) return null;
  const refused = lockedChange(state.committed.timeline, project.timeline);
  if (refused !== null) return refused;
  state.commit(
    { timeline: project.timeline, scenes: project.scenes, thumbnail: project.thumbnail },
    'Apply folder changes',
  );
  return null;
}
