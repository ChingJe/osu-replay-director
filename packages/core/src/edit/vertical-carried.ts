// Which elements of a horizontal video go into the vertical one made from it.

import { copyData } from '../field-checks.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type { EditTimeline } from './edit-timeline.ts';
import { presetTracksLookOf } from './preset-tracks-apply.ts';
import type { ApplyTracksContext } from './preset-tracks-apply.ts';
import type { LayoutPresetTracks } from './preset-tracks.ts';
import { removeClipsAndEmptyTracks } from './remove-clips.ts';

/**
 * `timeline` without the elements of the game and the application, among the clips `among` (absent:
 * all), that applying `tracks` gives no look. Such an element would keep its place of the
 * horizontal picture, or one its skin gives it at the edges of the vertical frame. The texts,
 * pictures and videos the user added stay.
 */
export function withoutUncarried(
  timeline: Readonly<EditTimeline>,
  tracks: Readonly<LayoutPresetTracks>,
  context: ApplyTracksContext,
  among?: ReadonlySet<string>,
): EditTimeline {
  const lookOf = presetTracksLookOf(timeline, tracks, context);
  const gone = new Set<string>();
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element' || ELEMENT_TYPE_INFO[clip.type].userAdded) continue;
      if (among !== undefined && !among.has(clip.id)) continue;
      if (lookOf(clip, track.id) === null) gone.add(clip.id);
    }
  }
  const result = copyData(timeline) as EditTimeline;
  removeClipsAndEmptyTracks(result, gone);
  return result;
}
