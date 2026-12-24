import { jobAssetHashes } from '@ord/core';
import { MEDIA_ELEMENT_TYPES, elementClipFile } from '@ord/core/edit';
import type { ClipLayer, EditTimeline } from '@ord/core/edit';
import { currentStyles } from '../render/pack/installed-packs.ts';
import type { MediaNeed } from '../render/media/asset-media.ts';

/** The files a clip shows. */
export interface ClipMedia {
  /** The file of a picture or video clip, and whether it loops; null for any other clip. */
  readonly file: Pick<MediaNeed, 'file' | 'loop'> | null;
  /** The files another clip shows in what it draws: a player's picture, an option of its style. */
  readonly pictures: readonly string[];
}

/** What each clip of `timeline` shows of the library, by clip id; a clip that shows nothing is not in it. */
export function mediaSources(timeline: EditTimeline): ReadonlyMap<string, ClipMedia> {
  const styles = currentStyles();
  const sources = new Map<string, ClipMedia>();
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'element' && MEDIA_ELEMENT_TYPES.includes(clip.type)) {
        const file = elementClipFile(clip, styles);
        if (file === null) continue;
        sources.set(clip.id, { file: { file, loop: clip.options.loop === true }, pictures: [] });
      } else if (clip.kind === 'element' || clip.kind === 'scene') {
        const pictures = [...jobAssetHashes({ clips: [clip] }, styles)];
        if (pictures.length > 0) sources.set(clip.id, { file: null, pictures });
      }
    }
  }
  return sources;
}

/**
 * The frames the layers show of `sources`, the layers of each plan at its time of `times` (video
 * ms): of the picture and video clips' own files, at the file times the layers give, and of the
 * pictures inside other clips, at the card's own time on a card and the video's on an element.
 */
export function mediaNeeds(
  sources: ReadonlyMap<string, ClipMedia>,
  plans: readonly (readonly ClipLayer[])[],
  times: readonly number[],
): { files: MediaNeed[]; pictures: MediaNeed[] } {
  const files: MediaNeed[] = [];
  const pictures: MediaNeed[] = [];
  plans.forEach((layers, at) => {
    for (const layer of layers) {
      if (layer.kind !== 'element' && layer.kind !== 'scene') continue;
      if (layer.kind === 'element' && layer.offline !== null) continue;
      const source = sources.get(layer.clipId);
      if (source === undefined) continue;
      const clip = layer.clipId;
      const time = layer.kind === 'scene' ? layer.sceneTime : (layer.clock ?? times[at]!);
      if (source.file !== null) files.push({ ...source.file, clip, time });
      for (const file of source.pictures) pictures.push({ file, loop: false, clip, time });
    }
  });
  return { files, pictures };
}
