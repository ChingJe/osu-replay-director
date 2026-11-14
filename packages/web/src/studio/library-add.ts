/**
 * Putting what the library offers on the time line: an element (a built-in one the video does not
 * show, a text, a picture, a video or a logo of the user's), or a file of the library (a picture or
 * video becomes an element showing it, a sound file a sound clip). Pressing a button adds it where
 * the rules put it (a new track in the category's group, the clip over the play); dropping it on
 * a track puts its clip on that track at the pointer's time. Each is one step of the history.
 */

import { BUILTIN_ELEMENTS, ELEMENT_TYPE_INFO, MAX_ADDED_ELEMENTS } from '@ord/core';
import type { AssetRef, ElementType, VideoLayout, VideoScene } from '@ord/core';
import {
  EDIT_LIMITS,
  MIN_CLIP_MS,
  PROJECT_MEDIA,
  PROJECT_MEDIA_NAMES,
  applyEdit,
  placeElementClip,
  projectMediaLane,
  reconcileElementClips,
} from '@ord/core/edit';
import type {
  EditTimeline,
  NewClip,
  ProjectMedia,
  ProjectMediaParams,
  TimelineEdit,
} from '@ord/core/edit';
import { SOUND_TYPES, VIDEO_TYPES } from '@ord/core';
import { assetType, knownAssets, mediaLengths } from '../assets/asset-catalogue.ts';
import { audioProblem } from '../assets/audio-files.ts';
import { mediaShape } from '../assets/media-shape.ts';
import type { MediaShape } from '../assets/media-shape.ts';
import {
  addBuiltin,
  addCustomElement,
  addElementOfType,
  elementName,
  setOption,
} from '../project/layout-edit.ts';
import type { AddedType } from '../project/layout-edit.ts';
import { MEDIA_FULL, withMedia } from './media/media-list.ts';
import { onFrame } from './timeline/axis.ts';
import type { StudioState } from '../project/studio-state.ts';

/** What the library offers to put on the time line. */
export type LibraryItem =
  | { kind: 'builtin'; id: string }
  | { kind: 'type'; type: ElementType }
  | { kind: 'custom'; type: AddedType }
  | { kind: 'file'; sha256: string }
  /** The project's own media: a card, the song, the play, the background, the failure effect. */
  | { kind: 'project'; item: ProjectMedia };

/** Where a drop put the item: a track, and the video time under the pointer. */
export interface DropTarget {
  readonly track: string;
  readonly at: number;
}

/** The media type the drag's data carries, so that a lane can tell what is over it. */
export const LIBRARY_DRAG_TYPE = 'application/x-ord-library';

/** The kind of lane an item goes on. */
function laneKindOf(item: LibraryItem): 'video' | 'audio' {
  if (item.kind === 'project') return projectMediaLane(item.item);
  if (item.kind !== 'file') return 'video';
  const type = assetType(item.sha256);
  return type !== null && (SOUND_TYPES as readonly string[]).includes(type) ? 'audio' : 'video';
}

/** The data a drag of `item` carries, and the type that says where it may be dropped. */
export function dragData(item: LibraryItem): { type: string; data: string } {
  return { type: `${LIBRARY_DRAG_TYPE}-${laneKindOf(item)}`, data: JSON.stringify(item) };
}

/** The item a drag carries (null when it is no library item). */
export function itemOfDrag(data: string): LibraryItem | null {
  try {
    const value: unknown = JSON.parse(data);
    if (typeof value !== 'object' || value === null) return null;
    const item = value as LibraryItem;
    if (item.kind === 'project') {
      return (PROJECT_MEDIA as readonly unknown[]).includes(item.item) ? item : null;
    }
    return item.kind === 'builtin' ||
      item.kind === 'type' ||
      item.kind === 'custom' ||
      item.kind === 'file'
      ? item
      : null;
  } catch {
    return null;
  }
}

/** The layout with the element of `item`, and its id; null when the layout has no room for it. */
function withElement(
  layout: Readonly<VideoLayout>,
  item:
    | Exclude<LibraryItem, { kind: 'file' | 'project' }>
    | { kind: 'file'; sha256: string; type: AddedType; shape: MediaShape | null },
  scene: VideoScene,
): { layout: VideoLayout; id: string } | null {
  switch (item.kind) {
    case 'builtin': {
      return { layout: addBuiltin(layout, item.id), id: item.id };
    }
    case 'type':
      return addElementOfType(layout, item.type);
    case 'custom':
      return addCustomElement(layout, item.type, scene);
    case 'file': {
      const added = addCustomElement(layout, item.type, scene, item.shape);
      if (added === null) return null;
      let next = setOption(added.layout, added.id, 'file', item.sha256);
      // A video with sound mixes it in, as a sound clip linked to the video's.
      if (item.type === 'video' && item.shape?.hasAudio === true) {
        next = setOption(next, added.id, 'audio', 'mix');
      }
      return { layout: next, id: added.id };
    }
  }
}

/** The name of the item for the history. */
function itemName(item: LibraryItem): string {
  switch (item.kind) {
    case 'builtin':
      return ELEMENT_TYPE_INFO[BUILTIN_ELEMENTS.find((b) => b.id === item.id)!.type].name;
    case 'type':
    case 'custom':
      return ELEMENT_TYPE_INFO[item.type].name;
    case 'file':
      return knownAssets().get(item.sha256)?.name ?? 'file';
    case 'project':
      return PROJECT_MEDIA_NAMES[item.item];
  }
}

/**
 * Applies `edits` to `timeline` in turn, each made from the one before; the message of the first
 * refusal, or the time line and the ids the last edit selected.
 */
type Step = (timeline: EditTimeline, select: readonly string[]) => TimelineEdit | null;

function chain(
  state: StudioState,
  timeline: EditTimeline,
  layout: VideoLayout,
  edits: readonly Step[],
): { timeline: EditTimeline; select: readonly string[] } | string {
  let current = timeline;
  let select: readonly string[] = [];
  for (const make of edits) {
    const edit = make(current, select);
    if (edit === null) continue;
    const result = applyEdit(current, layout, edit, state.editContext());
    if (!result.ok) return result.reason;
    current = result.timeline;
    select = result.select ?? [];
  }
  return { timeline: current, select };
}

/** Puts the element clip `elementId` on the track of `drop` at its time, and drops the track it was made on if now empty. */
function dropElementClip(
  state: StudioState,
  timeline: EditTimeline,
  layout: VideoLayout,
  elementId: string,
  drop: DropTarget,
): EditTimeline | string {
  const found = timeline.video.flatMap((track) =>
    track.clips.flatMap((clip) =>
      clip.kind === 'element' && clip.elementId === elementId ? [{ clip, track }] : [],
    ),
  );
  const made = found.at(-1);
  if (made === undefined) return timeline;
  const outcome = chain(state, timeline, layout, [
    () => ({
      op: 'move',
      clips: [made.clip.id],
      delta: drop.at - made.clip.start,
      toTrack: drop.track,
      alone: false,
    }),
    (tl) =>
      tl.video.find((track) => track.id === made.track.id)?.clips.length === 0 &&
      made.track.id !== drop.track
        ? { op: 'removeTrack', track: made.track.id }
        : null,
  ]);
  return typeof outcome === 'string' ? outcome : outcome.timeline;
}

/** A sound clip of `sha256` at `start` for as long as the file plays (or 10 s when that is not known). */
function soundClip(sha256: string, start: number): NewClip | null {
  const asset = knownAssets().get(sha256);
  if (asset === undefined) return null;
  const length = mediaLengths().get(sha256);
  return {
    kind: 'media',
    start,
    disabled: false,
    name: null,
    gainDb: 0,
    fadeInMs: 0,
    fadeOutMs: 0,
    volume: [],
    source: { kind: 'asset', asset: { sha256, type: asset.type, name: asset.name } },
    inPoint: 0,
    // The length is known by now (the header's, or the decoder's); 10 s only for a file with none.
    duration: Math.max(100, Math.min(length ?? 10_000, 30 * 60_000)),
    stream: 0,
    loop: false,
  };
}

/** `sha256` as the media list names it; null when the library does not know it. */
function mediaRefOf(sha256: string): AssetRef | null {
  const asset = knownAssets().get(sha256);
  return asset === undefined ? null : { sha256, type: asset.type, name: asset.name };
}

/** The place a sound clip goes: the track of the drop if the clip fits there, else a new track at the bottom. */
function addSound(
  state: StudioState,
  sha256: string,
  start: number,
  drop: DropTarget | null,
): string | null {
  const clip = soundClip(sha256, start);
  if (clip === null) return 'That file is not in the library any more';
  const base = state.committed;
  const edits: Step[] = [];
  if (drop === null) {
    edits.push((tl) => ({ op: 'addTrack', kind: 'audio', index: tl.audio.length, group: null }));
    edits.push((_tl, select) => ({ op: 'addClip', track: select[0]!, clip }));
  } else {
    edits.push(() => ({ op: 'addClip', track: drop.track, clip }));
  }
  const outcome = chain(state, base.timeline, base.layout, edits);
  if (typeof outcome === 'string') return outcome;
  const media = withMedia(base.media, [mediaRefOf(sha256)!]);
  if (media === null) return MEDIA_FULL;
  state.commit(
    { timeline: outcome.timeline, media },
    `Add ${itemName({ kind: 'file', sha256 })}`,
    false,
  );
  state.select({ clips: outcome.select });
  return null;
}

export interface AddOptions {
  /** The scene the monitor shows: the elements added go into it. */
  readonly scene: VideoScene;
  /** The playhead, video ms. */
  readonly playhead: number;
  /** Where the item was dropped; null when its button was pressed. */
  readonly drop: DropTarget | null;
  /** What the project's own media take from the rules and the settings. */
  readonly params: ProjectMediaParams;
}

/**
 * Puts `item` on the time line as one step; null when it was, else why it was not (for the
 * status line). A sound file whose length the library could not tell from its header is decoded
 * first (to give its clip the real length), so the answer is then a promise.
 */
function addLibraryItem(
  state: StudioState,
  item: LibraryItem,
  options: AddOptions,
): string | null | Promise<string | null> {
  if (item.kind === 'project') return addProjectMedia(state, item.item, options);
  if (item.kind === 'file') {
    const type = assetType(item.sha256);
    if (type === null) return 'That file is not in the library any more';
    if ((SOUND_TYPES as readonly string[]).includes(type)) {
      if (!mediaLengths().has(item.sha256) && type !== 'm4a') {
        return audioProblem(item.sha256).then((problem) =>
          problem !== null
            ? problem
            : addSound(
                state,
                item.sha256,
                Math.max(0, options.drop?.at ?? options.playhead),
                options.drop,
              ),
        );
      }
      return addSound(
        state,
        item.sha256,
        Math.max(0, options.drop?.at ?? options.playhead),
        options.drop,
      );
    }
    const kind: AddedType = (VIDEO_TYPES as readonly string[]).includes(type) ? 'video' : 'image';
    // The file's size gives its box its proportions; a file that cannot be read gets the default.
    return mediaShape(item.sha256, type).then((shape) =>
      addElement(state, { kind: 'file', sha256: item.sha256, type: kind, shape }, options),
    );
  }
  return addElement(state, item, options);
}

/**
 * Puts the project's own media on the time line as one step (a new track and the clips together):
 * where it was dropped, else where the rules of `placeMedia` say.
 */
function addProjectMedia(
  state: StudioState,
  item: ProjectMedia,
  options: AddOptions,
): string | null {
  const outcome = state.edit({
    op: 'placeMedia',
    item,
    at: Math.max(0, options.drop?.at ?? options.playhead),
    track: options.drop?.track ?? null,
    params: options.params,
  });
  return outcome.ok ? null : outcome.reason;
}

/** The sound files being read for their length: pressing Add again must not add a second clip. */
const reading = new Set<string>();

/** Whether `item` is a sound file that is still being read to be added. */
export function isBeingAdded(item: LibraryItem): boolean {
  return item.kind === 'file' && reading.has(item.sha256);
}

/**
 * Adds `item` as {@link addLibraryItem} does and tells `report` why when it cannot, or when
 * something fails on the way (a sound file that cannot be read). A file already being added is
 * not added again, and the user is told. Never rejects.
 */
export async function addAndReport(
  state: StudioState,
  item: LibraryItem,
  options: AddOptions,
  report: (problem: string) => void,
): Promise<void> {
  if (isBeingAdded(item)) {
    report('That file is already being added');
    return;
  }
  if (item.kind === 'file') reading.add(item.sha256);
  try {
    const problem = await addLibraryItem(state, item, options);
    if (problem !== null) report(problem);
  } catch (error) {
    report(error instanceof Error ? error.message : String(error));
  } finally {
    if (item.kind === 'file') reading.delete(item.sha256);
  }
}

function addElement(
  state: StudioState,
  item: Parameters<typeof withElement>[1],
  options: AddOptions,
): string | null {
  const base = state.committed;
  const adding = withElement(base.layout, item, options.scene);
  if (adding === null) return `A video has at most ${MAX_ADDED_ELEMENTS} elements of your own.`;
  let added = adding;
  let timeline = reconcileElementClips(
    base.timeline,
    added.layout,
    base.layout,
    state.editContext().facts.appears,
  );
  let told: string | null = null;
  if (item.kind === 'file' && item.type === 'video') {
    // A video plays once for its own length from where it is put, not over the whole play.
    const length = item.shape?.durationMs ?? mediaLengths().get(item.sha256) ?? null;
    if (length !== null) {
      const { frameMs } = state.editContext();
      const duration = Math.max(MIN_CLIP_MS, Math.round(length / frameMs) * frameMs);
      const start = onFrame(Math.max(0, options.drop?.at ?? options.playhead), frameMs);
      timeline = placeElementClip(timeline, added.id, start, duration);
    }
    // Its sound could not be added (a project has a limited number of audio tracks): the element
    // is muted, not left to mix in a sound that has no clip.
    const mixes = added.layout.elements.find((entry) => entry.id === added.id)?.options.audio;
    const hasSound = timeline.audio.some((track) =>
      track.clips.some(
        (clip) =>
          clip.kind === 'media' &&
          clip.source.kind === 'element' &&
          clip.source.elementId === added.id,
      ),
    );
    if (mixes === 'mix' && !hasSound) {
      added = { ...added, layout: setOption(added.layout, added.id, 'audio', 'muted') };
      told = `The video's sound was not added: a project has at most ${EDIT_LIMITS.audioTracks} audio tracks. It is muted.`;
    }
  }
  if (options.drop !== null) {
    const dropped = dropElementClip(state, timeline, added.layout, added.id, options.drop);
    // A drop that cannot be made leaves the clip where the rules put it.
    if (typeof dropped === 'string') state.say(`${dropped}; the clip was added over the play`);
    else timeline = dropped;
  }
  const element = added.layout.elements.find((entry) => entry.id === added.id);
  // A file put on the time line is in the project's media list too.
  const listed = item.kind === 'file' ? mediaRefOf(item.sha256) : null;
  const media = listed === null ? base.media : withMedia(base.media, [listed]);
  if (media === null) return MEDIA_FULL;
  state.commit(
    { layout: added.layout, timeline, media },
    `Add ${element === undefined ? itemName(item as LibraryItem) : elementName(element)}`,
  );
  state.selectElement(added.id);
  if (told !== null) state.say(told);
  return null;
}
