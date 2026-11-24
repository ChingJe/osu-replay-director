import { MEDIA_ELEMENT_TYPES, elementClipFile } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { currentStyles } from '../render/pack/installed-packs.ts';
import type { MediaNeed } from '../render/media/asset-media.ts';

/** The file and looping of each picture and video clip of `timeline`, by clip id. */
export function mediaSources(
  timeline: EditTimeline,
): ReadonlyMap<string, Pick<MediaNeed, 'file' | 'loop'>> {
  const sources = new Map<string, Pick<MediaNeed, 'file' | 'loop'>>();
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element' || !MEDIA_ELEMENT_TYPES.includes(clip.type)) continue;
      const file = elementClipFile(clip, currentStyles());
      if (file !== null) sources.set(clip.id, { file, loop: clip.options.loop === true });
    }
  }
  return sources;
}
