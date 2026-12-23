/** Reading the beatmap values of stored clips one by one: one that cannot be read costs no other. */

import { firstProblem, isPlainObject } from '../field-checks.ts';
import { checkBeatmapOverrides } from '../styles/beatmap-overrides.ts';
import type { EditTimeline } from './edit-timeline.ts';

/** Takes the values that may not be stored off the clips of `timeline`, and returns what each was. */
export function dropUnreadBeatmapValues(timeline: EditTimeline): string[] {
  const dropped: string[] = [];
  for (const clip of timeline.video.flatMap((track) => track.clips)) {
    if ((clip.kind !== 'scene' && clip.kind !== 'element') || clip.beatmap === undefined) continue;
    const stored: unknown = clip.beatmap;
    const read = Object.entries(isPlainObject(stored) ? stored : {}).filter(([field, value]) => {
      const problem = firstProblem(() => checkBeatmapOverrides({ [field]: value }, clip.id));
      if (problem !== null) dropped.push(`${field}: ${problem}`);
      return problem === null;
    });
    if (!isPlainObject(stored)) dropped.push(`${clip.id}: not a set of values`);
    if (read.length === 0) delete clip.beatmap;
    else clip.beatmap = Object.fromEntries(read);
  }
  return dropped;
}
