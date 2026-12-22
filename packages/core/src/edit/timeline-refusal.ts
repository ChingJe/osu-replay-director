/** Why a time line cannot be kept in a project, as the user is told of a refused edit. */

import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { editTimelineProblem } from './check-edit-timeline.ts';
import { usedSkinEnvironments } from './clip-skins.ts';
import type { EditTimeline } from './edit-timeline.ts';
import { timelineAssets } from './media-assets.ts';
import { MAX_SKIN_ENVIRONMENTS } from './playfield-look.ts';

/** Why a time line with too many skins is refused: the one refusal a user meets in ordinary work. */
export const TOO_MANY_SKINS = `A time line can use at most ${MAX_SKIN_ENVIRONMENTS} different skins (counting the ignore-beatmap switches). Use the Skin menu, or select the clips that still use the old skin too.`;

/**
 * Why `timeline` is refused, for the user; null when it is one that a project can be opened with
 * again (`editTimelineProblem` accepts it) and its skins, by `styles`, are within the limit.
 */
export function timelineRefusal(
  timeline: Readonly<EditTimeline>,
  styles: StyleRegistry = BUILTIN_STYLES,
): string | null {
  if (usedSkinEnvironments(timeline, styles).length > MAX_SKIN_ENVIRONMENTS) return TOO_MANY_SKINS;
  const problem = editTimelineProblem(timeline, {
    looks: 'stored',
    assets: timelineAssets(timeline),
  });
  return problem === null ? null : `That would make the time line invalid: ${problem}`;
}
