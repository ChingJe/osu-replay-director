/**
 * The steps the person takes on a look folder that change the project as steps of its history:
 * `Apply folder changes` and `Install…`: the person's own steps, so `Undo` takes each back in one
 * go, and the first refuses a locked track. (A new version of a folder that arrives by itself is
 * no step; see `project/style-link-apply.ts`.)
 */

import type { StyleFolderState } from '@ord/core';
import { followLook } from '@ord/core/edit';
import { lookInput, lookPlanOf, placesGivenBy } from '../project/look-plan.ts';
import type { StyleLinks } from '../project/style-links.ts';
import { swapProjectStyles } from '../project/style-swap.ts';
import type { StudioState } from '../project/studio-state.ts';
import { installedPacks } from '../render/pack/installed-packs.ts';
import { lockedChange } from './look-put-in.ts';

const packOf = (id: string) => installedPacks().find((pack) => pack.manifest.id === id);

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
  const given = new Set(latest.applied?.given ?? []);
  const { project } = followLook(state.committed, lookInput(plan, 'replace', state, given));
  if (project !== state.committed) {
    const refused = lockedChange(state.committed.timeline, project.timeline);
    if (refused !== null) return refused;
    state.commit(
      { timeline: project.timeline, scenes: project.scenes, thumbnail: project.thumbnail },
      'Apply folder changes',
    );
  }
  // The tracks of this version are in the project now: none of them is ever given again.
  const places = placesGivenBy(plan);
  if (places.some((place) => !given.has(place))) {
    void links.markApplied(latest.link, plan.number, places, plan.next);
  }
  return null;
}

/**
 * Puts the styles `installed` gives in place of the versions of the folder, then stops watching
 * it. The folder is taken as the link is when the clips are changed, not as the row the person
 * clicked was drawn: every clip of the family, in whatever version it is drawn, is given the
 * installed style.
 */
export async function installedLook(
  links: StyleLinks,
  state: StudioState,
  folder: StyleFolderState,
  installed: ReadonlyMap<string, string>,
): Promise<boolean> {
  const to = new Map<string, string>();
  const now = links.states().find((known) => known.link === folder.link) ?? folder;
  for (const [place, ids] of Object.entries(now.families)) {
    const id = installed.get(place);
    if (id !== undefined) for (const family of ids) to.set(family, id);
  }
  if (to.size === 0) return false;
  const next = swapProjectStyles(state.committed, (styleId) => to.get(styleId) ?? null);
  if (next !== state.committed) {
    state.commit(
      { timeline: next.timeline, scenes: next.scenes, thumbnail: next.thumbnail },
      `Install ${folder.name}`,
    );
  }
  await links.stop(folder.link);
  return true;
}
