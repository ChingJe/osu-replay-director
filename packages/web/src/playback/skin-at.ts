/**
 * Which skin the video draws the play with at a moment: what the `{skin}` of a text is the name
 * of. The preview, the playback screen and the export all ask here, so they write the same name.
 */

import { playfieldLookAtVideoTime, primaryPlayfieldLook } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';

/**
 * The id of the skin of the playfield clip drawn at video time `time`, the moment the text is
 * drawn (the topmost drawn one, as the picture is); where none is drawn, or the video time is
 * not known (null), the skin of the video's first playfield clip (the default skin without one),
 * as the time line has it now. It does not depend on which replay range the text itself reads.
 */
export function skinIdAt(
  timeline: Pick<EditTimeline, 'video' | 'clockRate'>,
  time: number | null,
): string {
  return (time === null ? primaryPlayfieldLook(timeline) : playfieldLookAtVideoTime(timeline, time))
    .skinId;
}
