/**
 * Putting what the library offers on the time line: an element (a built-in one the video does not
 * show, a text, a picture, a video or a logo of the user's), the project's own media, or a file of
 * the library (see `place-file.ts`). Pressing a button adds it where the rules put it; dropping it
 * on a track puts its clip on that track at the pointer's time. Each is one step of the history.
 */

import { BUILTIN_ELEMENTS, ELEMENT_TYPE_INFO, MAX_ADDED_ELEMENTS, SOUND_TYPES } from '@ord/core';
import type { ElementType, VideoLayout, VideoScene } from '@ord/core';
import {
  EDIT_LIMITS,
  PROJECT_MEDIA,
  applyEdit,
  projectMediaLane,
  reconcileElementClips,
} from '@ord/core/edit';
import type { EditTimeline, PlaceParams, ProjectMedia } from '@ord/core/edit';
import { assetType } from '../assets/asset-catalogue.ts';
import {
  addBuiltin,
  addCustomElement,
  addElementOfType,
  elementName,
} from '../project/layout-edit.ts';
import type { AddedType } from '../project/layout-edit.ts';
import type { LongVideoHost } from './media/long-video.ts';
import { placeFile } from './place-file.ts';
import { showPlacedNotice } from './place-notice.ts';
import { showToast } from '../ui/toast.ts';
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
  item: Exclude<LibraryItem, { kind: 'file' | 'project' }>,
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
  }
}

/** The name of the item for the history. */
function itemName(item: Exclude<LibraryItem, { kind: 'file' | 'project' }>): string {
  switch (item.kind) {
    case 'builtin':
      return ELEMENT_TYPE_INFO[BUILTIN_ELEMENTS.find((b) => b.id === item.id)!.type].name;
    case 'type':
    case 'custom':
      return ELEMENT_TYPE_INFO[item.type].name;
  }
}

/**
 * Puts the element clip `elementId` on the track of `drop` at its time, and removes the track it
 * was made on if that is empty now.
 */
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
  const moved = applyEdit(
    timeline,
    layout,
    {
      op: 'move',
      clips: [made.clip.id],
      delta: drop.at - made.clip.start,
      toTrack: drop.track,
      alone: false,
    },
    state.editContext(),
  );
  if (!moved.ok) return moved.reason;
  const emptied =
    moved.timeline.video.find((track) => track.id === made.track.id)?.clips.length === 0;
  if (!emptied || made.track.id === drop.track) return moved.timeline;
  const removed = applyEdit(
    moved.timeline,
    layout,
    { op: 'removeTrack', track: made.track.id },
    state.editContext(),
  );
  return removed.ok ? removed.timeline : removed.reason;
}

export interface AddOptions {
  /** The scene the monitor shows: the elements added go into it. */
  readonly scene: VideoScene;
  /** The playhead, video ms. */
  readonly playhead: number;
  /** Where the item was dropped; null when its button was pressed. */
  readonly drop: DropTarget | null;
  /** What the project's own media take from the rules and the settings. */
  readonly params: PlaceParams;
  /** Zooms the timeline to show the whole video (a button of the notice). */
  readonly fit: () => void;
  /** How a long video is asked about. */
  readonly long: LongVideoHost;
}

/**
 * Puts `item` on the time line as one step; null when it was, else why it was not (for the
 * status line). A file is put by `placeFile`, which may have to read it first, so the answer is a
 * promise.
 */
async function addLibraryItem(
  state: StudioState,
  item: LibraryItem,
  options: AddOptions,
): Promise<string | null> {
  if (item.kind === 'project') return addProjectMedia(state, item.item, options);
  if (item.kind === 'file') {
    const placed = await placeFile(state, item.sha256, options);
    if (!placed.ok) return placed.problem;
    showPlacedNotice(placed.name, placed.notes, EDIT_LIMITS.audioTracks, {
      fit: options.fit,
      keepCardLength: () => void keepCardLength(state, item.sha256, options, placed),
    });
    return null;
  }
  return addElement(state, item, options);
}

/**
 * Takes the placing back and puts the file again without lengthening the card, as long as the
 * length it came to: still one step, and nothing is asked again. Only while that placing is the
 * last step (`step` is the time line it made): after other edits Undo would take back something
 * else. If the second placing fails the first is done again. A problem is told in a toast; never
 * rejects.
 */
async function keepCardLength(
  state: StudioState,
  sha256: string,
  options: AddOptions,
  placed: { step: EditTimeline; duration: number },
): Promise<void> {
  if (state.committed.timeline !== placed.step) return;
  state.undo();
  try {
    const again = await placeFile(state, sha256, {
      ...options,
      params: { ...options.params, extendEndCard: false },
      duration: placed.duration,
    });
    if (again.ok) return;
    if (again.problem !== null) showToast(again.problem, 'error');
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error), 'error');
  }
  // It could not be done differently: what the user had stays.
  state.redo();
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
    item: { kind: 'project', item },
    at: Math.max(0, options.drop?.at ?? options.playhead),
    track: options.drop?.track ?? null,
    params: options.params,
  });
  return outcome.ok ? null : outcome.reason;
}

/** The files being read to be added: pressing Add again must not add a second clip. */
const reading = new Set<string>();

/** Whether `item` is a file that is still being read to be added. */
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
  item: Exclude<LibraryItem, { kind: 'file' | 'project' }>,
  options: AddOptions,
): string | null {
  const base = state.committed;
  const added = withElement(base.layout, item, options.scene);
  if (added === null) return `A video has at most ${MAX_ADDED_ELEMENTS} elements of your own.`;
  let timeline = reconcileElementClips(
    base.timeline,
    added.layout,
    base.layout,
    state.editContext().facts.appears,
  );
  if (options.drop !== null) {
    const dropped = dropElementClip(state, timeline, added.layout, added.id, options.drop);
    // A drop that cannot be made leaves the clip where the rules put it.
    if (typeof dropped === 'string') state.say(`${dropped}; the clip was added over the play`);
    else timeline = dropped;
  }
  const element = added.layout.elements.find((entry) => entry.id === added.id);
  state.commit(
    { layout: added.layout, timeline },
    `Add ${element === undefined ? itemName(item) : elementName(element)}`,
  );
  state.selectElement(added.id);
  return null;
}
