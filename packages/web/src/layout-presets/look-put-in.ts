/**
 * Putting a whole look in the project as one step of its history: what creating a look folder
 * from the project (or from a layout preset) and opening a folder this project has not applied
 * before do. The look's styles are the folder's drafts; the project's own look is replaced as
 * applying a layout preset does.
 */

import { CLASSIC_THEME, sameData } from '@ord/core';
import type { LayoutPresetParts, StyleFolderState } from '@ord/core';
import { timelineRefusal } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Prefs } from '../prefs/prefs.ts';
import { refuseLockedTrack } from '../project/locked-track.ts';
import { isShrunkFor, unreadSkinNotes } from '../project/look-fit.ts';
import type { LookFit } from '../project/look-fit.ts';
import {
  lookMisfit,
  lookPlanOf,
  placesGivenBy,
  prepareLook,
  shapeOfShown,
} from '../project/look-plan.ts';
import type { LookPlan } from '../project/look-plan.ts';
import type { StudioProject } from '../project/project.ts';
import { shownStyles } from '../project/style-link-states.ts';
import type { ProjectMark, StyleLinks } from '../project/style-links.ts';
import { swapProjectStyles } from '../project/style-swap.ts';
import type { StudioState } from '../project/studio-state.ts';
import { installedPack } from '../render/pack/installed-packs.ts';
import { LayoutPresetApplyError, projectFromParts } from './layout-preset-look.ts';

/** What a look that would change a locked track is refused with. */
const LOCKED_LOOK = 'A track of the look is locked';

/**
 * The reason a change of the time line is refused: a locked track would change (its clips, or
 * the track itself going), else null.
 */
export function lockedChange(before: EditTimeline, after: EditTimeline): string | null {
  return refuseLockedTrack(
    before,
    (track) => {
      const now = after.video.find((candidate) => candidate.id === track.id);
      return now === undefined || !sameData(now, track);
    },
    LOCKED_LOOK,
  );
}

/** The reason a change of the styles of clips on a locked track is refused: one of `styles` is drawn there. */
export function lockedStyles(timeline: EditTimeline, styles: ReadonlySet<string>): string | null {
  return refuseLockedTrack(
    timeline,
    (track) =>
      track.clips.some(
        (clip) => (clip.kind === 'element' || clip.kind === 'scene') && styles.has(clip.styleId),
      ),
    LOCKED_LOOK,
  );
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
 * The change that puts the look `parts` (in the project's shape) in the project of `state`, as
 * applying a layout preset does; the classic theme is not given the settings' accent (the look says what the theme is).
 * Throws what refuses it (a limit of the time line), changing nothing.
 */
function lookChange(
  parts: Readonly<LayoutPresetParts>,
  state: StudioState,
  prefs: Prefs,
  fit: LookFit | null,
): Partial<StudioProject> {
  const given = { ...prefs, export: { ...prefs.export, accent: CLASSIC_THEME.accent } };
  try {
    const change = projectFromParts(
      lookPartsOf(parts),
      state.committed,
      given,
      state.editContext(),
      () => {},
      () => {},
      null,
    );
    if (change.timeline !== undefined && fit !== null) {
      change.timeline = fit.withPictures(parts.tracks, change.timeline);
    }
    return change;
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
  fit: LookFit | null,
): Partial<StudioProject> {
  return changeOf({ ...state.committed, ...lookChange(parts, state, prefs, fit) });
}

/**
 * Why the step that puts the look of `parts` in the project of `state` would be refused (a
 * locked track would change, a limit of the time line), else null. Nothing is changed.
 */
export function lookRefusal(
  parts: Readonly<LayoutPresetParts>,
  state: StudioState,
  prefs: Prefs,
  fit: LookFit | null,
): string | null {
  try {
    const { timeline } = lookChange(parts, state, prefs, fit);
    if (timeline === undefined) return null;
    return (
      lockedChange(state.committed.timeline, timeline) ??
      timelineRefusal(timeline, state.editContext().styles)
    );
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Puts the whole look the folder `folder` shows in the project of `state` as one step called
 * `label`: as applying a layout preset does (the elements of the time line by their tracks, the
 * cards, the new-card looks and the thumbnail), the styles drafts of the folder; then tells the
 * main process which version is in the project. The classic theme is not given the settings'
 * accent: the folder says what the theme is.
 *
 * With `keep` (the folder was made from the project as it is: the id of the style each place had
 * there) nothing of the project is taken away: only the clips, cards and the thumbnail drawn in
 * those styles are drawn in the folder's copies, so the picture is the one there was, and the
 * tracks and clips the folder cannot hold stay as they are.
 *
 * `left` when the page was left for another project or `cancelled` says so before the step was
 * made (nothing is changed, and the link is stopped); throws, having changed nothing, when the
 * look cannot be put in (a track is locked, the folder cannot be read, a limit of the time line).
 * That the main process is told which version is in the project is not waited for to fail: what
 * could not be told is told again later.
 */
export async function putLookIn(input: {
  links: StyleLinks;
  state: StudioState;
  folder: StyleFolderState;
  label: string;
  mark: ProjectMark;
  prefs: Prefs;
  cancelled?: () => boolean;
  /** The project had the link already: it stays when the step is not made. */
  followed?: boolean;
  keep?: ReadonlyMap<string, string>;
  /** Told after the step when a horizontal look was made smaller, with what could not be. */
  shrunk?: (notes: readonly string[]) => void;
}): Promise<LookIn> {
  const { links, state, label, mark } = input;
  const newest = (): StyleFolderState =>
    links.states().find((known) => known.link === input.folder.link) ?? input.folder;
  const into = () => ({ timeline: state.committed.timeline, fit: links.fit });
  /** Whether the step may still be made, after a wait. */
  const stays = async (): Promise<boolean> => {
    if ((await links.readyFor(mark)) && input.cancelled?.() !== true) return true;
    if (input.followed !== true) await links.discard(input.folder.link);
    return false;
  };
  let latest: StyleFolderState;
  let plan: LookPlan | 'unfitted' | null;
  // Again for a version saved, or another skin given to the project, during a wait.
  do {
    latest = newest();
    plan = null;
    const misfit = lookMisfit(latest, state.committed.timeline);
    if (misfit !== null) throw new Error(misfit);
    const ready = await links.prepare(Object.values(shownStyles(latest)));
    if (!(await stays())) return 'left';
    if (newest() !== latest) continue;
    if (!ready) break;
    const skins = prepareLook(latest, installedPack, into());
    if (skins !== null) {
      await skins;
      if (!(await stays())) return 'left';
    }
    plan = lookPlanOf(latest, installedPack, into());
  } while (newest() !== latest || (plan === 'unfitted' && links.fit !== null));
  if (plan === null || plan === 'unfitted') {
    throw new Error('The folder could not be read. Try again.');
  }
  let next: StudioProject;
  if (input.keep === undefined) {
    next = { ...state.committed, ...lookChange(plan.next, state, input.prefs, links.fit) };
  } else {
    const drafts = shownStyles(latest);
    const to = new Map<string, string>();
    for (const [place, from] of input.keep) {
      const draft = drafts[place];
      if (draft !== undefined) to.set(from, draft);
    }
    next = swapProjectStyles(state.committed, (styleId) => to.get(styleId) ?? null);
  }
  const { timeline } = state.committed;
  const refused = lockedChange(timeline, next.timeline);
  if (refused !== null) throw new Error(refused);
  const follows = links.follows(latest);
  const made = state.commit(changeOf(next), label);
  if (!made.ok) throw new Error(made.reason);
  if (!follows) links.startedNow(latest, plan.base);
  if (isShrunkFor(shapeOfShown(latest), timeline)) input.shrunk?.(unreadSkinNotes(plan));
  await links.markApplied(latest.link, plan.number, placesGivenBy(plan), plan);
  return 'done';
}
