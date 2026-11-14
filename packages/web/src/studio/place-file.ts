/**
 * Putting a file of the library on the time line (the Media tab's Add button, a drop on a track):
 * a picture or video becomes an element of the layout and a clip of it, a sound file a sound
 * clip. Everything goes through `placeMedia`, so the tracks are found by the same rules as for
 * the project's own media, and the element, the clips and the project's media list arrive as one
 * step of the history.
 */

import { MAX_ADDED_ELEMENTS, SOUND_TYPES, VIDEO_TYPES } from '@ord/core';
import type { AssetInfo, AssetRef } from '@ord/core';
import { MIN_CLIP_MS, applyEdit, soundPicks, timelineEnd } from '@ord/core/edit';
import type {
  MediaItem,
  PlaceNotes,
  ProjectMediaParams,
  SoundPick,
  TimelineEdit,
} from '@ord/core/edit';
import { knownAssets, mediaLengths } from '../assets/asset-catalogue.ts';
import { audioProblem } from '../assets/audio-files.ts';
import { mediaShape } from '../assets/media-shape.ts';
import type { MediaShape } from '../assets/media-shape.ts';
import { addCustomElement, setOption } from '../project/layout-edit.ts';
import type { AddedType } from '../project/layout-edit.ts';
import type { StudioState } from '../project/studio-state.ts';
import type { VideoLayout, VideoScene } from '@ord/core';
import { MEDIA_FULL, withMedia } from './media/media-list.ts';

/** What a file of the library is put on the time line as. */
type FileItem = Exclude<MediaItem, { kind: 'project' }>;

/** Where and how a file is put on the time line. */
export interface PlaceOptions {
  /** The scene the monitor shows: the element of a picture or video is in it. */
  readonly scene: VideoScene;
  /** The playhead, video ms. */
  readonly playhead: number;
  /** Where the file was dropped (a track and a video time); null when its button was pressed. */
  readonly drop: { readonly track: string; readonly at: number } | null;
  /** What `placeMedia` takes. */
  readonly params: ProjectMediaParams;
  /** How long a picture lasts, ms (the setting). */
  readonly pictureMs: number;
}

/** What putting a file on the time line came to. */
export type PlaceResult =
  | {
      readonly ok: true;
      readonly name: string;
      readonly label: string;
      readonly notes: PlaceNotes;
      /** The end of the video after the placing when the file made the video longer; else null. */
      readonly longerTo: number | null;
    }
  /** `problem`: why it was not placed. */
  | { readonly ok: false; readonly problem: string };

const refuse = (problem: string): PlaceResult => ({ ok: false, problem });

/** `sha256` as the media list names it. */
function referenceOf(asset: Readonly<AssetInfo>): AssetRef {
  return { sha256: asset.sha256, type: asset.type, name: asset.name };
}

/**
 * The sound clips a file comes with: the sound tracks chosen when it was imported, or, for a file
 * that was not (nothing is recorded of it), every sound track on a clip of its own. Only tracks
 * the file has count.
 */
function chosenSounds(asset: Readonly<AssetInfo>, tracks: number): SoundPick[] {
  const all = Array.from({ length: tracks }, (_, track) => track);
  const choice = asset.sounds ?? { tracks: all, mix: false };
  return soundPicks({
    tracks: choice.tracks.filter((track) => track < tracks),
    mix: choice.mix,
  });
}

/** What was found out of a file (the part that takes a wait), before the project is touched. */
type Looked =
  | { readonly kind: 'sound'; readonly length: number }
  | {
      readonly kind: 'picture' | 'video';
      readonly shape: MediaShape | null;
      /** How long the item lasts as placed whole, ms. */
      readonly length: number;
    };

/**
 * Looks at the file: a sound file's length (decoded first when the library could not tell it from
 * its header), a picture's or video's proportions, sound tracks and length. A sentence for the user
 * when it cannot be used.
 */
async function look(
  asset: Readonly<AssetInfo>,
  frameMs: number,
  pictureMs: number,
): Promise<Looked | string> {
  if ((SOUND_TYPES as readonly string[]).includes(asset.type)) {
    if (!mediaLengths().has(asset.sha256) && asset.type !== 'm4a') {
      const problem = await audioProblem(asset.sha256);
      if (problem !== null) return problem;
    }
    // The length is known by now (the header's, or the decoder's): the whole file is placed.
    const length = mediaLengths().get(asset.sha256);
    if (length === undefined) return `The length of ${asset.name} is not known: it cannot be read.`;
    return { kind: 'sound', length: Math.max(MIN_CLIP_MS, length) };
  }
  // The file's size gives its box its proportions; a file that cannot be read gets the default.
  const shape = await mediaShape(asset.sha256, asset.type);
  if (!(VIDEO_TYPES as readonly string[]).includes(asset.type)) {
    // On a frame of the video, like a video's length.
    return {
      kind: 'picture',
      shape,
      length: Math.max(MIN_CLIP_MS, Math.round(pictureMs / frameMs) * frameMs),
    };
  }
  const length = shape?.durationMs ?? mediaLengths().get(asset.sha256) ?? null;
  if (length === null) return `The length of ${asset.name} is not known: it cannot be read.`;
  // A video plays once from where it is put, for its own length, on a frame of the video.
  return {
    kind: 'video',
    shape,
    length: Math.max(MIN_CLIP_MS, Math.round(length / frameMs) * frameMs),
  };
}

/**
 * The item for a file looked at, lasting `duration` ms, and, for a picture or video, `layout`
 * with its element: added by the rules of the layout editor, with the proportions of the file and
 * a video that plays its own sound once.
 */
function itemOf(
  asset: Readonly<AssetInfo>,
  looked: Looked,
  duration: number,
  layout: Readonly<VideoLayout>,
  scene: VideoScene,
): { item: FileItem; layout: VideoLayout; element: string | null } | string {
  if (looked.kind === 'sound') {
    return {
      item: {
        kind: 'sound',
        asset: referenceOf(asset),
        inPoint: 0,
        duration,
        sounds: chosenSounds(asset, 1),
      },
      layout,
      element: null,
    };
  }
  const type: AddedType = looked.kind === 'video' ? 'video' : 'image';
  const added = addCustomElement(layout, type, scene, looked.shape);
  if (added === null) return `A video has at most ${MAX_ADDED_ELEMENTS} elements of your own.`;
  let next = setOption(added.layout, added.id, 'file', asset.sha256);
  const sounds = looked.kind === 'video' ? chosenSounds(asset, looked.shape?.soundTracks ?? 0) : [];
  if (sounds.length > 0) next = setOption(next, added.id, 'audio', 'mix');
  return {
    item: { kind: 'element', elementId: added.id, inPoint: 0, duration, sounds },
    layout: next,
    element: added.id,
  };
}

/**
 * Puts the file `sha256` of the library on the time line from the playhead (or where it was
 * dropped) as one step of the history: its element (for a picture or video), its clips and its
 * place in the project's media list. What takes a wait (reading the file) is done first; the
 * project is read after it, so that nothing changed meanwhile is overwritten. A video lasts its
 * whole length (a clip is cut at the longest video); to use a part of it, trim the clip.
 */
export async function placeFile(
  state: StudioState,
  sha256: string,
  options: PlaceOptions,
): Promise<PlaceResult> {
  const asset = knownAssets().get(sha256);
  if (asset === undefined) return refuse('That file is not in the library any more');
  const looked = await look(asset, state.editContext().frameMs, options.pictureMs);
  if (typeof looked === 'string') return refuse(looked);
  const duration = looked.length;
  const base = state.committed;
  const made = itemOf(asset, looked, duration, base.layout, options.scene);
  if (typeof made === 'string') return refuse(made);
  const media = withMedia(base.media, [referenceOf(asset)]);
  if (media === null) return refuse(MEDIA_FULL);
  const { item } = made;
  const edit: TimelineEdit = {
    op: 'placeMedia',
    item,
    at: Math.max(0, options.drop?.at ?? options.playhead),
    track: options.drop?.track ?? null,
    params: options.params,
  };
  let layout = made.layout;
  const result = applyEdit(base.timeline, layout, edit, state.editContext());
  if (!result.ok) return refuse(result.reason);
  const notes = result.notes!;
  // The sound of a video that has no audio track to be on is not mixed in: the element is muted.
  if (item.kind === 'element' && item.sounds.length > 0 && notes.soundClips === 0) {
    layout = setOption(layout, item.elementId, 'audio', 'muted');
  }
  const was = timelineEnd(base.timeline);
  const now = timelineEnd(result.timeline);
  const longerTo = now > was + state.editContext().frameMs / 2 ? now : null;
  state.commit(
    { ...(made.element === null ? {} : { layout }), timeline: result.timeline, media },
    result.label,
    made.element !== null,
  );
  state.select({ clips: result.select ?? [] });
  return {
    ok: true,
    name: asset.name,
    label: result.label,
    notes,
    longerTo,
  };
}
