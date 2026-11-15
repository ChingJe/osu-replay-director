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
  FileItem,
  PlaceNotes,
  ProjectMediaParams,
  SoundPick,
  TimelineEdit,
} from '@ord/core/edit';
import { knownAssets, mediaLengths } from '../assets/asset-catalogue.ts';
import { audioProblem } from '../assets/audio-files.ts';
import { mediaShape } from '../assets/media-shape.ts';
import type { MediaShape } from '../assets/media-shape.ts';
import { addCustomElement, setOption, updateElement } from '../project/layout-edit.ts';
import type { AddedType } from '../project/layout-edit.ts';
import type { StudioState } from '../project/studio-state.ts';
import type { LayoutRect, VideoLayout, VideoScene } from '@ord/core';
import { MEDIA_FULL, withMedia } from './media/media-list.ts';

/** Where and how a file is put on the time line. */
export interface PlaceOptions {
  /** The scene the monitor shows: the element of a picture or video is in it. */
  readonly scene: VideoScene;
  /** The playhead, video ms. */
  readonly playhead: number;
  /** Where the file was dropped (a track and a video time); null when its button was pressed. */
  readonly drop: { readonly track: string | null; readonly at: number } | null;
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
      /** The step the placing made in the history (see `StudioState.undoStep`). */
      readonly step: object | null;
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
export type Looked =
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

/** What a picture or video's element is set to once it is added: a box other than its default. */
type BoxOf = (shape: MediaShape | null, index: number) => LayoutRect | null;

/**
 * The item for the file number `index` looked at (it lasts as long as it was found to), and, for a picture or
 * video, `layout` with its element: added by the rules of the layout editor, with the proportions
 * of the file (or the box `boxOf` gives) and a video that plays its own sound once.
 */
function itemOf(
  asset: Readonly<AssetInfo>,
  looked: Looked,
  layout: Readonly<VideoLayout>,
  scene: VideoScene,
  index: number,
  boxOf: BoxOf | undefined,
): { item: FileItem; layout: VideoLayout; element: string | null } | string {
  const duration = looked.length;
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
  const box = boxOf?.(looked.shape, index) ?? null;
  if (box !== null) next = updateElement(next, added.id, { rect: box });
  const sounds = looked.kind === 'video' ? chosenSounds(asset, looked.shape?.soundTracks ?? 0) : [];
  if (sounds.length > 0) next = setOption(next, added.id, 'audio', 'mix');
  return {
    item: { kind: 'element', elementId: added.id, inPoint: 0, duration, sounds },
    layout: next,
    element: added.id,
  };
}

/** How several files go on the time line: one after another as a row, or each on its own from the same time. */
export type Arrangement = 'row' | 'each';

/** What differs when files are put on the monitor (a box of their own) rather than the time line. */
export interface PlaceFilesOptions extends PlaceOptions {
  readonly arrangement?: Arrangement;
  /** The box of each picture or video's element (index in the files), if not its default. */
  readonly boxOf?: BoxOf;
}

/** What placing the files of one item made, for the notes of the result. */
function mergeNotes(all: readonly PlaceNotes[]): PlaceNotes {
  return {
    where: all.flatMap((notes) => notes.where),
    pointedBusy: all.some((notes) => notes.pointedBusy),
    trimmedAtMax: all.some((notes) => notes.trimmedAtMax),
    skippedSounds: all.flatMap((notes) => notes.skippedSounds),
    soundClips: all.reduce((sum, notes) => sum + notes.soundClips, 0),
  };
}

/** The files of the library and what was found out of each (see {@link lookAtFiles}). */
export interface LookedFiles {
  readonly assets: readonly Readonly<AssetInfo>[];
  readonly seen: readonly Looked[];
}

/**
 * Reads the files `sha256s` of the library (the part of placing that takes a wait): each one's
 * length, proportions and sound tracks. A sentence for the user when one cannot be used.
 */
export async function lookAtFiles(
  state: StudioState,
  sha256s: readonly string[],
  pictureMs: number,
): Promise<LookedFiles | string> {
  const assets: Readonly<AssetInfo>[] = [];
  for (const sha256 of sha256s) {
    const asset = knownAssets().get(sha256);
    if (asset === undefined) return 'That file is not in the library any more';
    assets.push(asset);
  }
  if (assets.length === 0) return 'There is no file to place';
  const frameMs = state.editContext().frameMs;
  const seen: Looked[] = [];
  for (const asset of assets) {
    const looked = await look(asset, frameMs, pictureMs);
    if (typeof looked === 'string') return looked;
    seen.push(looked);
  }
  return { assets, seen };
}

/** What placing files comes to, worked out and not yet made. */
export interface FilesPlan {
  readonly layout: VideoLayout;
  readonly timeline: EditTimeline;
  readonly media: AssetRef[];
  /** The elements added for the pictures and videos; none for sounds only. */
  readonly elements: readonly string[];
  readonly label: string;
  readonly selected: readonly string[];
  readonly notes: PlaceNotes;
  readonly longerTo: number | null;
  readonly name: string;
}

/**
 * Works out putting the looked-at files on the time line as one step of the history, without
 * touching the project: their elements (for pictures and videos), their clips and their place in
 * the project's media list. By default (`row`) they follow each other from the playhead (or where
 * they were dropped) on one track and one track for each of their sound tracks; with `each`, every
 * file starts at the playhead and finds its own tracks. A video lasts its whole length (a clip is
 * cut at the longest video); to use a part of it, trim the clip. The marks of a drag and the drop
 * both come from this, so that what is shown is what is made.
 */
export function planFiles(
  state: StudioState,
  looked: LookedFiles,
  options: PlaceFilesOptions,
): FilesPlan | string {
  const { assets, seen } = looked;
  const frameMs = state.editContext().frameMs;
  const base = state.committed;
  let layout: VideoLayout = base.layout;
  const items: FileItem[] = [];
  const elements: string[] = [];
  for (const [index, asset] of assets.entries()) {
    const made = itemOf(asset, seen[index]!, layout, options.scene, index, options.boxOf);
    if (typeof made === 'string') return made;
    layout = made.layout;
    items.push(made.item);
    if (made.element !== null) elements.push(made.element);
  }
  const media = withMedia(
    base.media,
    assets.map((asset) => referenceOf(asset)),
  );
  if (media === null) return MEDIA_FULL;
  const at = Math.max(0, options.drop?.at ?? options.playhead);
  const edits: TimelineEdit[] =
    options.arrangement === 'each'
      ? items.map((item) => ({ op: 'placeMedia', item, at, track: null, params: options.params }))
      : [
          {
            op: 'placeMedia',
            item: items.length === 1 ? items[0]! : { kind: 'row', items },
            at,
            track: options.drop?.track ?? null,
            params: options.params,
          },
        ];
  let timeline = base.timeline;
  const notes: PlaceNotes[] = [];
  const selected: string[] = [];
  let label = '';
  for (const edit of edits) {
    const result = applyEdit(timeline, layout, edit, state.editContext());
    if (!result.ok) return result.reason;
    timeline = result.timeline;
    notes.push(result.notes!);
    selected.push(...(result.select ?? []));
    label = edits.length === 1 ? result.label : `Add ${items.length} files`;
  }
  // The sound of a video none of whose sound tracks got a track is not mixed in: its element is muted.
  const soundOf = new Set(
    timeline.audio.flatMap((track) =>
      track.clips.flatMap((clip) =>
        clip.kind === 'media' && clip.source.kind === 'element' ? [clip.source.elementId] : [],
      ),
    ),
  );
  for (const item of items) {
    if (item.kind === 'element' && item.sounds.length > 0 && !soundOf.has(item.elementId)) {
      layout = setOption(layout, item.elementId, 'audio', 'muted');
    }
  }
  const was = timelineEnd(base.timeline);
  const now = timelineEnd(timeline);
  return {
    layout,
    timeline,
    media,
    elements,
    label,
    selected,
    notes: mergeNotes(notes),
    longerTo: now > was + frameMs / 2 ? now : null,
    name: assets.length === 1 ? assets[0]!.name : `${assets.length} files`,
  };
}

/**
 * Puts the files `sha256s` of the library on the time line as one step of the history (see
 * {@link planFiles}). What takes a wait (reading the files) is done first; the project is read
 * after it, so that nothing changed meanwhile is overwritten.
 */
export async function placeFiles(
  state: StudioState,
  sha256s: readonly string[],
  options: PlaceFilesOptions,
): Promise<PlaceResult> {
  const looked = await lookAtFiles(state, sha256s, options.pictureMs);
  if (typeof looked === 'string') return refuse(looked);
  return commitFilesPlan(state, planFiles(state, looked, options));
}

/** Makes the plan one step of the history; the answer {@link placeFiles} gives. */
export function commitFilesPlan(state: StudioState, plan: FilesPlan | string): PlaceResult {
  if (typeof plan === 'string') return refuse(plan);
  state.commit(
    {
      ...(plan.elements.length === 0 ? {} : { layout: plan.layout }),
      timeline: plan.timeline,
      media: plan.media,
    },
    plan.label,
    plan.elements.length > 0,
  );
  state.select({ clips: [...plan.selected] });
  return {
    ok: true,
    name: plan.name,
    step: state.undoStep,
    notes: plan.notes,
    longerTo: plan.longerTo,
  };
}

/** {@link placeFiles} for one file. */
export function placeFile(
  state: StudioState,
  sha256: string,
  options: PlaceOptions,
): Promise<PlaceResult> {
  return placeFiles(state, [sha256], options);
}
