/**
 * Putting what the library offers on the time line: an element (a built-in one the video does not
 * show, a text, a picture or a video of the user's), the project's own media, or a file of
 * the library (see `place-file.ts`). Pressing a button adds it where the rules put it; dropping it
 * on a track puts its clip on that track at the pointer's time, on the monitor at the playhead
 * (a picture or element at the pointer). Each is one step of the history, and each is worked out
 * by a function that touches nothing (`planElement`, `projectMediaEdit`, `planFiles`), so that the
 * marks of a drag show exactly what the drop will make.
 */

import { EDIT_LIMITS, applyEdit, frameOfTimeline, shapeOf } from '@ord/core/edit';
import type {
  EditTimeline,
  ElementClipType,
  ProjectMedia,
  ProjectMediaParams,
  TimelineEdit,
} from '@ord/core/edit';
import { styleDefaultBox } from '../../render/hud/hud-styles.ts';
import { droppedBox, LANDSCAPE } from '../drop/drop-box.ts';
import { placeFile } from './place-file.ts';
import type { PlaceFilesOptions } from './place-file.ts';
import { showPlacedNotice } from './place-notice.ts';
import type { StudioState } from '../../project/studio-state.ts';

/** What the library offers to put on the time line. */
export type LibraryItem =
  /** An element: a new track with a clip of the type, in the type's default style. */
  | { kind: 'element'; type: ElementClipType }
  | { kind: 'file'; sha256: string }
  /** The project's own media: a card, the song, the play, the background, the failure effect. */
  | { kind: 'project'; item: ProjectMedia };

/** Where a drop put the item: a track (null: none under the pointer), and the video time under the pointer. */
export interface DropTarget {
  readonly track: string | null;
  readonly at: number;
}

export interface AddOptions {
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
    boxOf: (shape, _index, frame) => droppedBox(point, shape ?? LANDSCAPE, 0, frame),
  };
}

/** What adding an element makes, not yet made. */
export interface ElementPlan {
  readonly timeline: EditTimeline;
  /** The new clip. */
  readonly clip: string;
  readonly label: string;
  /** Said to the user when the drop could not be made as asked (the clip is where the rules put it). */
  readonly note: string | null;
  /** The box the clip is drawn in when it is dropped on the monitor (reference pixels); null when it is not or is not known. */
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  } | null;
}

/**
 * Works out adding the element of `item`: a new track with its clip over the play under the
 * playhead, or where it was dropped on the timeline, or, dropped on the monitor, with its box
 * centred on the point. A sentence for the user when it cannot be added. Changes nothing.
 */
export function planElement(
  state: StudioState,
  item: Extract<LibraryItem, { kind: 'element' }>,
  options: AddOptions,
): ElementPlan | string {
  const base = state.committed;
  const context = state.editContext();
  const at = Math.max(0, options.drop?.at ?? options.playhead);
  const added = applyEdit(
    base.timeline,
    { op: 'addElement', type: item.type, at, track: options.drop?.track ?? null },
    context,
  );
  if (!added.ok) return added.reason;
  const clip = added.select![0]!;
  let timeline = added.timeline;
  let box: ElementPlan['box'] = null;
  const { point } = options;
  if (point !== undefined) {
    // Centred on the point and kept inside the picture: the offset from the style's own box.
    const made = timeline.video.flatMap((track) => track.clips).find((entry) => entry.id === clip);
    const own = made?.kind === 'element' ? styleDefaultBox(made, shapeOf(base.timeline)) : null;
    if (own !== null) {
      const frame = frameOfTimeline(base.timeline);
      const x = Math.round(Math.min(frame.width - own.width, Math.max(0, point.x - own.width / 2)));
      const y = Math.round(
        Math.min(frame.height - own.height, Math.max(0, point.y - own.height / 2)),
      );
      const moved = applyEdit(
        timeline,
        { op: 'setProperty', clip, property: 'position', at: null, value: [x - own.x, y - own.y] },
        context,
      );
      if (moved.ok) {
        timeline = moved.timeline;
        box = { x, y, width: own.width, height: own.height };
      }
    }
  }
  return {
    timeline,
    clip,
    label: added.label,
    note: null,
    box,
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
    if (!placed.ok) return state.closed ? null : placed.problem;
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
  const made = state.commit({ timeline: plan.timeline }, plan.label);
  if (!made.ok) return made.reason;
  // Selecting ends a message of the status line, so the note is said after it.
  state.selectClip(plan.clip);
  if (plan.note !== null) state.say(plan.note);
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
