import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { editTimelineProblem } from './check-edit-timeline.ts';
import { usedSkinEnvironments } from './clip-skins.ts';
import type { EditTimeline } from './edit-timeline.ts';
import { shapeOf } from './frame-shape.ts';
import { timelineAssets } from './media-assets.ts';
import { MAX_SKIN_ENVIRONMENTS } from './playfield-look.ts';

export const SKIN_LIMIT = `A time line can use at most ${MAX_SKIN_ENVIRONMENTS} different skins (counting the ignore-beatmap switches).`;

export const TOO_MANY_SKINS = `${SKIN_LIMIT} Use the Skin menu, or select the clips that still use the old skin too.`;

export function timelineRefusal(
  timeline: Readonly<EditTimeline>,
  styles: StyleRegistry = BUILTIN_STYLES,
): string | null {
  if (usedSkinEnvironments(timeline, shapeOf(timeline), styles).length > MAX_SKIN_ENVIRONMENTS)
    return TOO_MANY_SKINS;
  const problem = editTimelineProblem(timeline, {
    looks: 'stored',
    assets: timelineAssets(timeline),
    severalPlays: true,
  });
  return problem === null ? null : `That would make the time line invalid: ${problem}`;
}
