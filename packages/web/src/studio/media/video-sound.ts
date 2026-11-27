/**
 * Giving a video clip the sound it was placed without (its sound was unticked, or its linked
 * sound clip was deleted): the timeline's "Add the video's sound". What is offered depends on the
 * file (it must have a sound track) and on the clip (it must have no sound clip linked); the
 * sound clips themselves are made by the `addVideoSound` edit, the way placing the video with its
 * sound makes them.
 */

import { clipPlaces, linkedSoundsOf } from '@ord/core/edit';
import type { EditTimeline, SoundPick } from '@ord/core/edit';
import type { AssetInfo, AssetRef } from '@ord/core';
import { knownAssets } from '../../assets/asset-catalogue.ts';
import { knownShape, mediaShape } from '../../assets/media-shape.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { clipFile } from './media-status.ts';
import { soundsForVideo } from '../library/place-file.ts';

/** What the menu of a video clip offers: the sound to add, or why it cannot be added. */
export type SoundOffer =
  | { readonly ok: true; readonly asset: AssetRef; readonly sounds: SoundPick[] }
  | { readonly ok: false; readonly why: string };

/** The video file clip `clipId` shows and its library entry; null for a clip that is no video. */
function videoFileOf(
  timeline: Readonly<EditTimeline>,
  clipId: string,
): { sha256: string; asset: Readonly<AssetInfo> | undefined } | null {
  const clip = clipPlaces(timeline).get(clipId)?.clip;
  if (clip?.kind !== 'element' || clip.type !== 'video') return null;
  const sha256 = clipFile(clip)?.sha256;
  return sha256 === undefined ? null : { sha256, asset: knownAssets().get(sha256) };
}

/**
 * What the menu of the clip `clipId` offers; null for a clip that is no video (no item). The
 * file's sound tracks are those {@link prepareOffer} has read.
 */
export function soundOffer(timeline: Readonly<EditTimeline>, clipId: string): SoundOffer | null {
  const file = videoFileOf(timeline, clipId);
  if (file === null) return null;
  const clip = clipPlaces(timeline).get(clipId)!.clip;
  if (clip.kind === 'element' && linkedSoundsOf(timeline, clip, currentStyles()).length > 0) {
    return { ok: false, why: 'This video has its sound already.' };
  }
  const { asset } = file;
  if (asset === undefined) return { ok: false, why: 'The video’s file is not in the library.' };
  const shape = knownShape(file.sha256);
  if (shape === null) return { ok: false, why: 'The video’s file cannot be read.' };
  if (shape.soundTracks === 0) return { ok: false, why: 'This video has no sound track.' };
  return {
    ok: true,
    asset: { sha256: asset.sha256, type: asset.type, name: asset.name },
    sounds: soundsForVideo(asset, shape.soundTracks),
  };
}

/**
 * Reads the sound tracks of the video `clipId` shows when that has not been done yet (so that
 * {@link soundOffer} can tell); null when nothing needs waiting for.
 */
export function prepareOffer(
  timeline: Readonly<EditTimeline>,
  clipId: string,
): Promise<void> | null {
  const file = videoFileOf(timeline, clipId);
  if (file === null || file.asset === undefined || knownShape(file.sha256) !== null) return null;
  return mediaShape(file.sha256, file.asset.type).then(() => undefined);
}

/** Adds the sound of the video clip `clipId` as one step of the history. */
export function addVideoSound(state: StudioState, clipId: string): void {
  const offer = soundOffer(state.timeline, clipId);
  if (offer === null || !offer.ok) return;
  state.edit({ op: 'addVideoSound', clip: clipId, asset: offer.asset, sounds: offer.sounds });
}
