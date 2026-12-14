/**
 * Putting a whole look in the project as one step of its history: what creating a look folder
 * from the project (or from a layout preset) and opening a folder this project has not applied
 * before do. The look's styles are the folder's drafts; the project's own look is replaced as
 * applying a layout preset does. A new version of the folder that comes later is no step (see
 * `project/style-link-apply.ts`).
 */

import { CLASSIC_THEME, sameData } from '@ord/core';
import type { LayoutPresetParts, StyleFolderState } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import type { Prefs } from '../prefs/prefs.ts';
import { lookPlanOf } from '../project/look-plan.ts';
import type { StudioProject } from '../project/project.ts';
import { shownStyles } from '../project/style-link-states.ts';
import type { ProjectMark, StyleLinks } from '../project/style-links.ts';
import type { StudioState } from '../project/studio-state.ts';
import { installedPacks } from '../render/pack/installed-packs.ts';
import { LayoutPresetApplyError, projectFromParts } from './layout-preset-look.ts';

const packOf = (id: string) => installedPacks().find((pack) => pack.manifest.id === id);

/**
 * The reason a change of the time line is refused: a locked track would change (its clips, or
 * the track itself going), else null.
 */
export function lockedChange(before: EditTimeline, after: EditTimeline): string | null {
  for (const track of before.video) {
    if (!track.locked) continue;
    const now = after.video.find((candidate) => candidate.id === track.id);
    if (now === undefined || !sameData(now, track)) return 'A track of the look is locked';
  }
  return null;
}

/** The project's change a step makes, as `commit` takes it. */
function changeOf(next: StudioProject): Partial<StudioProject> {
  return {
    timeline: next.timeline,
    scenes: next.scenes,
    thumbnail: next.thumbnail,
    layoutPresetId: null,
  };
}

/** What a step that puts a look in came to. */
export type LookIn = 'done' | 'left';

/** What of a layout preset's parts a look folder holds: the elements of the time line, the cards and the thumbnail. */
export function lookPartsOf(parts: Readonly<LayoutPresetParts>): LayoutPresetParts {
  const { tracks, scenes, thumb } = parts;
  return {
    ...(tracks === undefined ? {} : { tracks }),
    ...(scenes === undefined ? {} : { scenes }),
    ...(thumb === undefined ? {} : { thumb }),
  };
}

/**
 * The change that puts the look `parts` in the project of `state`, as applying a layout preset
 * does; the classic theme is not given the settings' accent (the look says what the theme is).
 * Throws what refuses it (a limit of the time line), changing nothing.
 */
function lookChange(
  parts: Readonly<LayoutPresetParts>,
  state: StudioState,
  prefs: Prefs,
): Partial<StudioProject> {
  const given = { ...prefs, export: { ...prefs.export, accent: CLASSIC_THEME.accent } };
  try {
    return projectFromParts(
      lookPartsOf(parts),
      state.committed,
      given,
      state.editContext(),
      () => {},
      () => {},
      null,
    );
  } catch (error) {
    if (error instanceof LayoutPresetApplyError) throw new Error(error.message);
    throw error;
  }
}

/** What the project of `state` would be with the look `parts` put in: the change to show as an edit in progress. */
export function lookPreview(
  parts: Readonly<LayoutPresetParts>,
  state: StudioState,
  prefs: Prefs,
): Partial<StudioProject> {
  return changeOf({ ...state.committed, ...lookChange(parts, state, prefs) });
}

/**
 * Puts the whole look the folder `folder` shows in the project of `state` as one step called
 * `label`: as applying a layout preset does (the elements of the time line by their tracks, the
 * cards, the new-card looks and the thumbnail), the styles drafts of the folder; then tells the
 * main process which version is in the project. The classic theme is not given the settings'
 * accent: the folder says what the theme is.
 *
 * `left` when the page was left for another project before the drafts were loaded (nothing is
 * changed, and the link is stopped); throws, having changed nothing, when the look cannot be put
 * in (a track is locked, the folder cannot be read, a limit of the time line).
 */
export async function putLookIn(input: {
  links: StyleLinks;
  state: StudioState;
  folder: StyleFolderState;
  label: string;
  mark: ProjectMark;
  prefs: Prefs;
}): Promise<LookIn> {
  const { links, state, label, mark } = input;
  const ids = Object.values(shownStyles(input.folder));
  const ready = await links.prepare(ids);
  if (!links.isHere(mark)) {
    await links.discard(input.folder.link);
    return 'left';
  }
  if (!ready) throw new Error('The folder could not be read. Try again.');
  const latest = links.states().find((known) => known.link === input.folder.link) ?? input.folder;
  const plan = lookPlanOf(latest, packOf);
  if (plan === null) throw new Error('The folder could not be read. Try again.');
  const made = lookChange(plan.next, state, input.prefs);
  const next = { ...state.committed, ...made };
  const refused = lockedChange(state.committed.timeline, next.timeline);
  if (refused !== null) throw new Error(refused);
  state.commit(changeOf(next), label);
  await links.markApplied(latest.link, plan.number);
  return 'done';
}
