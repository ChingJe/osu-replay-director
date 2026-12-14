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
 * `project` with every clip, card, new-card look and thumbnail drawn in a style `target` names
 * another for drawn in that one (the clips `pick` names, for the time line); `project` itself
 * when there are none.
 */
export function swapProjectStyles(
  project: StudioProject,
  pick: StylePick,
  target: (styleId: string) => string | null,
  context: StyleVersionContext = swapContext(),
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

/** The change of a project that draws each family in the version its swap names (`familyTarget`). */
export function swapFamilies(
  swaps: readonly StyleVersionSwap[],
  context?: StyleVersionContext,
): (project: StudioProject) => StudioProject {
  const target = (styleId: string): string | null => familyTarget(swaps, styleId);
  return (project) => swapProjectStyles(project, (clip) => target(clip.styleId), target, context);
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
