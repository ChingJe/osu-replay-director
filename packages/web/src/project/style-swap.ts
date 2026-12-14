/**
 * Putting a style in the place of other styles in the whole project the studio holds: its clips
 * and cards, the looks it gives new cards and its thumbnail (see `swapTimelineStyles`). One
 * function gives the project a new version of a watched folder's style, another the style the
 * clips selected are to be drawn in; both keep what the person set.
 */

import {
  familyTarget,
  swapSceneStyles,
  swapThumbnailStyle,
  swapTimelineStyles,
} from '@ord/core/edit';
import type { StylePick, StyleVersionContext, StyleVersionSwap } from '@ord/core/edit';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { stylePlaceOf } from '../render/hud/hud-styles.ts';
import type { StudioProject } from './project.ts';

/** What swapping needs of the page's styles, as they are now. */
export function swapContext(): StyleVersionContext {
  return { styles: currentStyles(), placeOf: stylePlaceOf };
}

/**
 * `project` with its clips and cards (those `pick` names a style for), its new-card looks and its
 * thumbnail drawn in the style `target` names for the one they have; `project` itself when there
 * is nothing to change. `target` returns null for a style to leave.
 */
function swapped(
  project: StudioProject,
  pick: StylePick,
  target: (styleId: string) => string | null,
  context: StyleVersionContext,
): StudioProject {
  const timeline = swapTimelineStyles(project.timeline, pick, context);
  const scenes = swapSceneStyles(project.scenes, target, context);
  const thumbnail = swapThumbnailStyle(
    project.thumbnail,
    target(project.thumbnail.styleId),
    context,
  );
  if (
    timeline === project.timeline &&
    scenes === project.scenes &&
    thumbnail === project.thumbnail
  ) {
    return project;
  }
  return { ...project, timeline, scenes, thumbnail };
}

/**
 * `project` with everything drawn in a style `target` names another for (clips, cards, new-card
 * looks, the thumbnail) drawn in that one, keeping what the person set.
 */
export function swapProjectStyles(
  project: StudioProject,
  target: (styleId: string) => string | null,
  context: StyleVersionContext = swapContext(),
): StudioProject {
  return swapped(project, (clip) => target(clip.styleId), target, context);
}

/** `project` with only the clips `ids` (of its time line) drawn in the style `target` names for theirs. */
export function swapClipStyles(
  project: StudioProject,
  ids: ReadonlySet<string>,
  target: (styleId: string) => string | null,
  context: StyleVersionContext = swapContext(),
): StudioProject {
  return swapped(
    project,
    (clip) => (ids.has(clip.id) ? target(clip.styleId) : null),
    () => null,
    context,
  );
}

/** The change of a project that draws each family in the version its swap names (`familyTarget`). */
export function swapFamilies(
  swaps: readonly StyleVersionSwap[],
): (project: StudioProject) => StudioProject {
  return (project) => swapProjectStyles(project, (styleId) => familyTarget(swaps, styleId));
}

/** Whether `project` draws anything in a style `swaps` would change. */
export function staysBehind(project: StudioProject, swaps: readonly StyleVersionSwap[]): boolean {
  const old = (styleId: string): boolean => familyTarget(swaps, styleId) !== null;
  return (
    old(project.thumbnail.styleId) ||
    Object.values(project.scenes).some((choices) =>
      choices.some((choice) => old(choice.styleId)),
    ) ||
    project.timeline.video.some((track) =>
      track.clips.some(
        (clip) => (clip.kind === 'element' || clip.kind === 'scene') && old(clip.styleId),
      ),
    )
  );
}
