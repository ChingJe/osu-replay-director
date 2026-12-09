/**
 * Which skin the video draws the play with at a moment: what the `{skin}` of a text is the name
 * of. The preview, the playback screen and the export all ask here, so they write the same name.
 */

import { playfieldLookAt } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';

/**
 * The id of the skin of the playfield clip drawn at beatmap time `time` (the topmost drawn one,
 * as the picture is: a disabled clip or a clip on a disabled track is skipped); where none is
 * drawn, the skin of the video's first playfield clip (the default skin without one).
 */
export function skinIdAt(timeline: Pick<EditTimeline, 'video'>, time: number): string {
  return playfieldLookAt(timeline, time).skinId;
}
