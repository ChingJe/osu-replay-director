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
  EditTimeline,
  MediaItem,
  PlaceNotes,
  PlaceParams,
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
import { settleLength, trimmedLength } from './media/long-video.ts';
import type { LongVideoHost } from './media/long-video.ts';
import { MEDIA_FULL, withMedia } from './media/media-list.ts';

/** What a file of the library is put on the time line as. */
type FileItem = Exclude<MediaItem, { kind: 'project' }>;

/** How long a picture lasts on the time line, ms. */
const PICTURE_MS = 5000;

/** Where and how a file is put on the time line. */
export interface PlaceOptions {
  /** The scene the monitor shows: the element of a picture or video is in it. */
  readonly scene: VideoScene;
  /** The playhead, video ms. */
  readonly playhead: number;
  /** Where the file was dropped (a track and a video time); null when its button was pressed. */
  readonly drop: { readonly track: string; readonly at: number } | null;
  /** What `placeMedia` takes. */
  readonly params: PlaceParams;
  /** How a long video is asked about. */
  readonly long: LongVideoHost;
  /** The length the file lasts, ms, when it is already settled (nothing is asked then). */
  readonly duration?: number;
}

/** What putting a file on the time line came to. */
export type PlaceResult =
  | {
      readonly ok: true;
      readonly name: string;
      readonly label: string;
      /** How long it lasts as placed, ms. */
      readonly duration: number;
      readonly notes: PlaceNotes;
      /** The time line the step made: the step is the last one while the project still has it. */
      readonly step: EditTimeline;
    }
  /** `problem`: why it was not placed; null when the user cancelled (nothing to tell). */
  | { readonly ok: false; readonly problem: string | null };

const refuse = (problem: string | null): PlaceResult => ({ ok: false, problem });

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

/** What was found out of a file (the part that takes a wait), before anything of the project is touched. */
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
async function look(asset: Readonly<AssetInfo>, frameMs: number): Promise<Looked | string> {
  if ((SOUND_TYPES as readonly string[]).includes(asset.type)) {
    if (!mediaLengths().has(asset.sha256) && asset.type !== 'm4a') {
      const problem = await audioProblem(asset.sha256);
      if (problem !== null) return problem;
    }
    // The length is known by now (the header's, or the decoder's); 10 s only for a file with none.
    return {
      kind: 'sound',
      length: Math.max(MIN_CLIP_MS, mediaLengths().get(asset.sha256) ?? 10_000),
    };
  }
  // The file's size gives its box its proportions; a file that cannot be read gets the default.
  const shape = await mediaShape(asset.sha256, asset.type);
  if (!(VIDEO_TYPES as readonly string[]).includes(asset.type)) {
    return { kind: 'picture', shape, length: PICTURE_MS };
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
 * How long the file lasts as placed: its own length, or, for a long video, what the user answers
 * (or has said they want without asking), which may cut it where the video ends; null when they
 * cancelled. Only a video is asked about: a sound file is no recording of hours, and a picture
 * lasts 5 s.
 */
async function settleDuration(
  state: StudioState,
  name: string,
  looked: Looked,
  options: PlaceOptions,
): Promise<number | null> {
  if (looked.kind !== 'video') return looked.length;
  const { frameMs } = state.editContext();
  const at = Math.max(0, Math.round((options.drop?.at ?? options.playhead) / frameMs) * frameMs);
  const end = timelineEnd(state.committed.timeline);
  const choice = await settleLength(options.long, {
    name,
    length: looked.length,
    at,
    end,
    frameMs,
  });
  if (choice === 'cancel') return null;
  // `settleLength` gave `trim` only when there is room for a clip.
  return choice === 'whole' ? looked.length : trimmedLength(at, end, frameMs)!;
}

/**
 * Puts the file `sha256` of the library on the time line from the playhead (or where it was
 * dropped) as one step of the history: its element (for a picture or video), its clips and its
 * place in the project's media list. What takes a wait (reading the file, the question about a
 * long video) is done first; the project is read after it, so that nothing changed meanwhile is
 * overwritten. With `options.duration` the file lasts that long and nothing is asked.
 */
export async function placeFile(
  state: StudioState,
  sha256: string,
  options: PlaceOptions,
): Promise<PlaceResult> {
  const asset = knownAssets().get(sha256);
  if (asset === undefined) return refuse('That file is not in the library any more');
  const looked = await look(asset, state.editContext().frameMs);
  if (typeof looked === 'string') return refuse(looked);
  const duration = options.duration ?? (await settleDuration(state, asset.name, looked, options));
  if (duration === null) return refuse(null);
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
    duration: item.duration,
    notes,
    step: state.committed.timeline,
  };
}
