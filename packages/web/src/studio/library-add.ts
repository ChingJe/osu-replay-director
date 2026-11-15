/**
 * Putting what the library offers on the time line: an element (a built-in one the video does not
 * show, a text, a picture, a video or a logo of the user's), the project's own media, or a file of
 * the library (see `place-file.ts`). Pressing a button adds it where the rules put it; dropping it
 * on a track puts its clip on that track at the pointer's time, on the monitor at the playhead
 * (a picture or element at the pointer). Each is one step of the history, and each is worked out
 * by a function that touches nothing (`planElement`, `projectMediaEdit`, `planFiles`), so that the
 * marks of a drag show exactly what the drop will make.
 */

import {
  BUILTIN_ELEMENTS,
  ELEMENT_TYPE_INFO,
  MAX_ADDED_ELEMENTS,
  REFERENCE_FRAME,
} from '@ord/core';
import type { ElementType, VideoLayout, VideoScene } from '@ord/core';
import { EDIT_LIMITS, applyEdit, reconcileElementClips } from '@ord/core/edit';
import type { EditTimeline, ProjectMedia, ProjectMediaParams, TimelineEdit } from '@ord/core/edit';
import {
  addBuiltin,
  addCustomElement,
  addElementOfType,
  elementName,
  updateElement,
} from '../project/layout-edit.ts';
import type { AddedType } from '../project/layout-edit.ts';
import { droppedBox, LANDSCAPE } from './drop/drop-box.ts';
import { placeFile } from './place-file.ts';
import type { PlaceFilesOptions } from './place-file.ts';
import { showPlacedNotice } from './place-notice.ts';
import type { StudioState } from '../project/studio-state.ts';

/** What the library offers to put on the time line. */
export type LibraryItem =
  | { kind: 'builtin'; id: string }
  | { kind: 'type'; type: ElementType }
  | { kind: 'custom'; type: AddedType }
  | { kind: 'file'; sha256: string }
  /** The project's own media: a card, the song, the play, the background, the failure effect. */
  | { kind: 'project'; item: ProjectMedia };

/** Where a drop put the item: a track (null: none under the pointer), and the video time under the pointer. */
export interface DropTarget {
  readonly track: string | null;
  readonly at: number;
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
 * Puts the element clip `elementId` at the time of `drop`: on its track when that is free and of
 * the right kind, else where the clip was made (a new track), and removes the track the clip was
 * made on if that is empty now.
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
  const moveTo = (toTrack: string) =>
    applyEdit(
      timeline,
      layout,
      {
        op: 'move',
        clips: [made.clip.id],
        delta: drop.at - made.clip.start,
        toTrack,
        alone: false,
      },
      state.editContext(),
    );
  const pointed =
    drop.track !== null && timeline.video.some((track) => track.id === drop.track)
      ? moveTo(drop.track)
      : null;
  // A track that is busy, locked or of the other kind: the clip keeps its time on the track it was made on.
  const moved = pointed?.ok === true ? pointed : moveTo(made.track.id);
  if (!moved.ok) return moved.reason;
  const emptied =
    moved.timeline.video.find((track) => track.id === made.track.id)?.clips.length === 0;
  if (!emptied) return moved.timeline;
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
  /** Where the item was dropped on the timeline; null when its button was pressed or it was dropped on the monitor. */
  readonly drop: DropTarget | null;
  /** Where it was dropped on the monitor (reference pixels); a picture or element is put there, from the playhead. */
  readonly point?: { readonly x: number; readonly y: number };
  /** What the project's own media take from the rules and the settings. */
  readonly params: ProjectMediaParams;
  /** How long a picture lasts, ms (the setting). */
  readonly pictureMs: number;
  /** Zooms the timeline to show the whole video (a button of the notice). */
  readonly fit: () => void;
}

/** The edit that puts the project's own media `item` on the time line: where it was dropped, else where the rules say. */
export function projectMediaEdit(item: ProjectMedia, options: AddOptions): TimelineEdit {
  return {
    op: 'placeMedia',
    item: { kind: 'project', item },
    at: Math.max(0, options.drop?.at ?? options.playhead),
    track: options.drop?.track ?? null,
    params: options.params,
  };
}

/** What placing a file of the library takes: dropped on the monitor, its picture gets a box at the point. */
export function fileOptionsOf(options: AddOptions): PlaceFilesOptions {
  const { point } = options;
  if (point === undefined) return options;
  return {
    ...options,
    arrangement: 'each',
    boxOf: (shape) => droppedBox(point, shape ?? LANDSCAPE, 0),
  };
}

/** What adding an element makes, not yet made. */
export interface ElementPlan {
  readonly layout: VideoLayout;
  readonly timeline: EditTimeline;
  readonly id: string;
  readonly label: string;
  /** Said to the user when the drop could not be made as asked (the clip is where the rules put it). */
  readonly note: string | null;
}

/**
 * Works out adding the element of `item`: the layout with it and the time line with its clip,
 * where it was dropped on the timeline, or, dropped on the monitor, with its box centred on the
 * point. A sentence for the user when it cannot be added. Changes nothing.
 */
export function planElement(
  state: StudioState,
  item: Exclude<LibraryItem, { kind: 'file' | 'project' }>,
  options: AddOptions,
): ElementPlan | string {
  const base = state.committed;
  const added = withElement(base.layout, item, options.scene);
  if (added === null) return `A video has at most ${MAX_ADDED_ELEMENTS} elements of your own.`;
  let layout = added.layout;
  const { point } = options;
  if (point !== undefined) {
    const rect = layout.elements.find((entry) => entry.id === added.id)?.rect;
    if (rect) {
      // Its own size, centred on the point and kept inside the picture.
      const { width, height } = rect;
      const x = Math.round(
        Math.min(REFERENCE_FRAME.width - width, Math.max(0, point.x - width / 2)),
      );
      const y = Math.round(
        Math.min(REFERENCE_FRAME.height - height, Math.max(0, point.y - height / 2)),
      );
      layout = updateElement(layout, added.id, { rect: { ...rect, x, y } });
    }
  }
  let timeline = reconcileElementClips(
    base.timeline,
    layout,
    base.layout,
    state.editContext().facts.appears,
  );
  let note: string | null = null;
  if (options.drop !== null) {
    const dropped = dropElementClip(state, timeline, layout, added.id, options.drop);
    // A drop that cannot be made leaves the clip where the rules put it.
    if (typeof dropped === 'string') note = `${dropped}; the clip was added over the play`;
    else timeline = dropped;
  }
  const element = layout.elements.find((entry) => entry.id === added.id);
  return {
    layout,
    timeline,
    id: added.id,
    label: `Add ${element === undefined ? itemName(item) : elementName(element)}`,
    note,
  };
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
  if (item.kind === 'project') {
    const outcome = state.edit(projectMediaEdit(item.item, options));
    return outcome.ok ? null : outcome.reason;
  }
  if (item.kind === 'file') {
    const placed = await placeFile(state, item.sha256, fileOptionsOf(options));
    if (!placed.ok) return placed.problem;
    showPlacedNotice(
      placed.name,
      placed.notes,
      EDIT_LIMITS.audioTracks,
      placed.longerTo,
      options.fit,
    );
    return null;
  }
  const plan = planElement(state, item, options);
  if (typeof plan === 'string') return plan;
  state.commit({ layout: plan.layout, timeline: plan.timeline }, plan.label);
  if (plan.note !== null) state.say(plan.note);
  state.selectElement(plan.id);
  return null;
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
