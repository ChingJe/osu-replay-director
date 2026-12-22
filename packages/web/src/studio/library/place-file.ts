/**
 * Putting a file of the library on the time line (the Media tab's Add button, a drop on a track):
 * a picture or video becomes an element clip showing it, a sound file a sound clip. Everything
 * goes through `placeMedia`, so the tracks are found by the same rules as for the project's own
 * media, and the clips and the project's media list arrive as one step of the history.
 */

import { SOUND_TYPES, VIDEO_TYPES } from '@ord/core';
import type { AssetInfo, AssetRef, LayoutRect } from '@ord/core';
import { MIN_CLIP_MS, applyEdit, soundPicks, timelineEnd } from '@ord/core/edit';
import type {
  EditTimeline,
  FileItem,
  PlaceNotes,
  ProjectMediaParams,
  SoundPick,
  TimelineEdit,
} from '@ord/core/edit';
import { knownAssets, mediaLengths } from '../../assets/asset-catalogue.ts';
import { audioProblem } from '../../assets/audio-files.ts';
import { mediaShape } from '../../assets/media-shape.ts';
import type { MediaShape } from '../../assets/media-shape.ts';
import { addedBox } from '../../project/element-clips.ts';
import { LaterEdit } from '../../project/later-edit.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { MEDIA_FULL, withMedia } from '../../project/media-list.ts';

/** Where and how a file is put on the time line. */
export interface PlaceOptions {
  /** The playhead, video ms. */
  readonly playhead: number;
  /** Where the file was dropped (a track and a video time); null when its button was pressed. */
  readonly drop: { readonly track: string | null; readonly at: number } | null;
  /** What `placeMedia` takes. */
  readonly params: ProjectMediaParams;
  /** How long a picture lasts, ms (the setting). */
  readonly pictureMs: number;
  /** The work the placing is part of, when that began before it (an import). */
  readonly work?: LaterEdit;
}

/** What is said of a file that was to go in a project that is not the open one any more. */
export const OTHER_VERSION = 'It was not placed: another version was opened.';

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

/**
 * The sound clips a video's sound is added with after it was placed: the tracks chosen when it was
 * imported, or, when that choice was no sound (it was unticked), every sound track on a clip of
 * its own, as placing it with its sound ticked makes them.
 */
export function soundsForVideo(asset: Readonly<AssetInfo>, tracks: number): SoundPick[] {
  const chosen = chosenSounds(asset, tracks);
  if (chosen.length > 0) return chosen;
  return soundPicks({ tracks: Array.from({ length: tracks }, (_, track) => track), mix: false });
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

/** The box a picture or video is put in, if not the default one (`addedBox`). */
type BoxOf = (shape: MediaShape | null, index: number) => LayoutRect | null;

/**
 * The item for the file number `index` looked at (it lasts as long as it was found to): a
 * picture or video clip in a box with the proportions of the file (or the box `boxOf` gives)
 * with a clip of each sound track chosen, or a sound file's clips.
 */
function itemOf(
  asset: Readonly<AssetInfo>,
  looked: Looked,
  index: number,
  boxOf: BoxOf | undefined,
): FileItem {
  const duration = looked.length;
  if (looked.kind === 'sound') {
    return {
      kind: 'sound',
      asset: referenceOf(asset),
      inPoint: 0,
      duration,
      sounds: chosenSounds(asset, 1),
    };
  }
  const rect = boxOf?.(looked.shape, index) ?? addedBox(looked.shape);
  const sounds = looked.kind === 'video' ? chosenSounds(asset, looked.shape?.soundTracks ?? 0) : [];
  return { kind: looked.kind, asset: referenceOf(asset), rect, inPoint: 0, duration, sounds };
}

/** How several files go on the time line: one after another as a row, or each on its own from the same time. */
export type Arrangement = 'row' | 'each';

/** What differs when files are put on the monitor (a box of their own) rather than the time line. */
export interface PlaceFilesOptions extends PlaceOptions {
  readonly arrangement?: Arrangement;
  /** The box of each picture or video (index in the files), if not its default. */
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
  readonly timeline: EditTimeline;
  readonly media: AssetRef[];
  readonly label: string;
  readonly selected: readonly string[];
  readonly notes: PlaceNotes;
  readonly longerTo: number | null;
  readonly name: string;
}

/**
 * Works out putting the looked-at files on the time line as one step of the history, without
 * touching the project: their clips and their place in the project's media list. By default (`row`) they follow each other from the playhead (or where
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
  const items: FileItem[] = assets.map((asset, index) =>
    itemOf(asset, seen[index]!, index, options.boxOf),
  );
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
    const result = applyEdit(timeline, edit, state.editContext());
    if (!result.ok) return result.reason;
    timeline = result.timeline;
    notes.push(result.notes!);
    selected.push(...(result.select ?? []));
    label = edits.length === 1 ? result.label : `Add ${items.length} files`;
  }
  const was = timelineEnd(base.timeline);
  const now = timelineEnd(timeline);
  return {
    timeline,
    media,
    label,
    selected,
    notes: mergeNotes(notes),
    longerTo: now > was + frameMs / 2 ? now : null,
    name: assets.length === 1 ? assets[0]!.name : `${assets.length} files`,
  };
}

/**
 * Puts the files `sha256s` of the library on the time line as one step of the history (see
 * {@link planFiles}) and selects them, unless the user has done something else meanwhile. Nothing
 * is placed when the project is not open any more by the time the files are read.
 */
export async function placeFiles(
  state: StudioState,
  sha256s: readonly string[],
  options: PlaceFilesOptions,
): Promise<PlaceResult> {
  const work = options.work ?? new LaterEdit(state);
  const looked = await lookAtFiles(state, sha256s, options.pictureMs);
  if ((await work.ready()) !== 'here') return refuse(OTHER_VERSION);
  if (typeof looked === 'string') return refuse(looked);
  return commitFilesPlan(work, planFiles(state, looked, options));
}

/** Makes the plan one step of the history; the answer {@link placeFiles} gives. */
function commitFilesPlan(work: LaterEdit, plan: FilesPlan | string): PlaceResult {
  if (typeof plan === 'string') return refuse(plan);
  const { state, undisturbed } = work;
  const made = state.commit({ timeline: plan.timeline, media: plan.media }, plan.label);
  if (!made.ok) return refuse(made.reason);
  if (undisturbed) state.select({ clips: [...plan.selected] });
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
