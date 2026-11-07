/**
 * The library files a time line's sound clips play: the places that keep or pack files (the
 * export job's list of files, the removal of unused files, a layout preset's packed files) ask
 * here which files a time line, or the saved tracks of a layout preset, refer to.
 */

import type { AssetRef } from '../asset-refs.ts';
import type { AudioClip, AudioTrack, EditTimeline, MediaAudioClip } from './edit-timeline.ts';
import type {
  LayoutPresetAudioTrack,
  LayoutPresetTrackPlace,
  LayoutPresetTracks,
} from './layout-preset-tracks.ts';

/** A sound clip as the time line or a layout preset keeps it: only its kind and source matter here. */
type KeptClip = Pick<AudioClip, 'kind'> | Pick<MediaAudioClip, 'kind' | 'source'>;

/**
 * The files of the media sound clips in `clips` whose source is a file (a video element's sound
 * is the element's own file, listed with the layout), one entry for each distinct file, in the
 * order the clips first use them. Disabled clips and muted tracks count: the user can turn them
 * on again.
 */
function clipAssets(clips: readonly KeptClip[]): AssetRef[] {
  const found = new Map<string, AssetRef>();
  for (const clip of clips) {
    if (clip.kind !== 'media' || !('source' in clip) || clip.source.kind !== 'asset') continue;
    const { asset } = clip.source;
    if (!found.has(asset.sha256)) found.set(asset.sha256, asset);
  }
  return [...found.values()];
}

/**
 * The files the sound clips of `timeline` play (see {@link clipAssets}). Also takes the `tracks`
 * part of a layout preset, whose audio list mixes saved tracks with the places of the structure
 * tracks (which hold no clips here).
 */
export function timelineAssets(
  timeline: Pick<EditTimeline, 'audio'> | Pick<LayoutPresetTracks, 'audio'>,
): AssetRef[] {
  const tracks: readonly (AudioTrack | LayoutPresetAudioTrack | LayoutPresetTrackPlace)[] =
    timeline.audio;
  const clips: KeptClip[] = [];
  for (const track of tracks) if ('clips' in track) clips.push(...track.clips);
  return clipAssets(clips);
}
