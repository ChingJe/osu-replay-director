/**
 * What a drop of one of the studio's own items would make, for the marks of a drag over the
 * timeline or the monitor: worked out by the functions the drop itself uses (`projectMediaEdit`
 * and `placeMedia`, `planFiles`, `planElement`) on the project as it is, which stay unchanged, so
 * that the ghost of a clip has the start, the length and the track the clip made by the drop will
 * have. Dragging files from the desktop shows the same marks with stand-ins (`drop-preview.ts`),
 * since their lengths are not known before the drop.
 */

import { SOUND_TYPES, VIDEO_TYPES } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { applyEdit, projectMediaLane } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { assetType } from '../../assets/asset-catalogue.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { fileOptionsOf, planElement, projectMediaEdit } from '../library-add.ts';
import type { AddOptions, DropTarget, LibraryItem } from '../library-add.ts';
import { planFiles } from '../place-file.ts';
import { droppedBox, LANDSCAPE } from './drop-box.ts';
import type { DraggedKind } from './drop-kinds.ts';
import { previewPlacing, previewTimelineDrop } from './drop-preview.ts';
import type { TimelineDropPreview } from './drop-preview.ts';
import type { ItemDrag } from './item-drag.ts';

/** What placing an item takes besides where it goes (see `AddOptions`). */
export type ItemContext = Omit<AddOptions, 'drop' | 'point'>;

/** The time lines before and after a drop, and the clip the label names. */
type DryRun =
  | {
      readonly before: EditTimeline;
      readonly after: EditTimeline;
      readonly first: string | undefined;
      /** Why the drop is not made as asked (the clip goes where the rules put it); null when it is. */
      readonly note: string | null;
    }
  | { readonly reason: string }
  /** Not known yet: the file is still being read. */
  | null;

/** What the file of an item is, to draw a stand-in for it before it is known. */
function kindOfItem(item: LibraryItem): DraggedKind {
  if (item.kind === 'project') return projectMediaLane(item.item) === 'audio' ? 'sound' : 'video';
  if (item.kind !== 'file') return 'video';
  const type = assetType(item.sha256);
  if (type !== null && (SOUND_TYPES as readonly string[]).includes(type)) return 'sound';
  return type !== null && (VIDEO_TYPES as readonly string[]).includes(type) ? 'video' : 'picture';
}

/** Makes the drop of the item of `drag` on a copy of the project: the time line before and after. */
function dryRun(
  state: StudioState,
  context: ItemContext,
  drag: ItemDrag,
  target: { drop: DropTarget | null; point?: { x: number; y: number } },
): DryRun {
  const options: AddOptions = { ...context, ...target };
  const base = state.committed;
  const { item } = drag;
  if (item.kind === 'project') {
    const result = applyEdit(
      base.timeline,
      base.layout,
      projectMediaEdit(item.item, options),
      state.editContext(),
    );
    return result.ok
      ? { before: base.timeline, after: result.timeline, first: result.select?.[0], note: null }
      : { reason: result.reason };
  }
  if (item.kind === 'file') {
    if (drag.looked === null) return null;
    if (typeof drag.looked === 'string') return { reason: drag.looked };
    const plan = planFiles(state, drag.looked, fileOptionsOf(options));
    return typeof plan === 'string'
      ? { reason: plan }
      : { before: base.timeline, after: plan.timeline, first: plan.selected[0], note: null };
  }
  const plan = planElement(state, item, options);
  return typeof plan === 'string'
    ? { reason: plan }
    : { before: base.timeline, after: plan.timeline, first: undefined, note: plan.note };
}

/** What the mark over the timeline shows for a drag of an item at `at` on `pointed`. */
export interface ItemTimelineMark {
  readonly preview: TimelineDropPreview;
  /** The length of the clips is not known yet (the file is being read): the blocks are a sketch. */
  readonly sketch: boolean;
}

/** What a drop of the item of `drag` at `at` on `pointed` would put on the timeline. */
export function previewItemOnTimeline(
  state: StudioState,
  context: ItemContext,
  drag: ItemDrag,
  pointed: string | null,
  at: number,
): ItemTimelineMark {
  const run = dryRun(state, context, drag, { drop: { track: pointed, at } });
  if (run === null) {
    const preview = previewTimelineDrop({
      state,
      params: context.params,
      scene: context.scene,
      kinds: [kindOfItem(drag.item)],
      pointed,
      at,
    });
    return { preview, sketch: true };
  }
  if ('reason' in run) return { preview: { ok: false, text: run.reason }, sketch: false };
  const placed = previewPlacing(state, run.before, run.after, run.first, pointed, at, 1);
  // The ghost is already where the clip really goes; the label says why that is not the pointed place.
  const preview =
    placed.ok && run.note !== null ? { ...placed, text: `${placed.text} · ${run.note}` } : placed;
  return { preview, sketch: false };
}

/** What the mark over the monitor shows for a drag of an item. */
export interface ItemMonitorMark {
  readonly text: string;
  /** A sound: it cannot be shown on screen. */
  readonly denied: boolean;
  /** Where its picture would go (reference pixels); null for what fills the frame. */
  readonly box: Readonly<LayoutRect> | null;
}

/** What a drop of the item of `drag` on the monitor, at `point` of the picture, would do. */
export function previewItemOnMonitor(
  state: StudioState,
  context: ItemContext,
  drag: ItemDrag,
  point: { x: number; y: number },
): ItemMonitorMark {
  const { item } = drag;
  if (kindOfItem(item) === 'sound') {
    return { text: 'Sound cannot be shown on screen', denied: true, box: null };
  }
  const run = dryRun(state, context, drag, { drop: null, point });
  if (run !== null && 'reason' in run) return { text: run.reason, denied: true, box: null };
  if (item.kind === 'project') {
    // What fills the frame goes at the playhead, on the track the rules find.
    const preview =
      run === null
        ? null
        : previewPlacing(state, run.before, run.after, run.first, null, context.playhead, 1);
    return { text: preview?.text ?? 'Place at the playhead', denied: false, box: null };
  }
  const text = 'Add as element here';
  if (item.kind === 'file') {
    const seen =
      typeof drag.looked === 'object' && drag.looked !== null ? drag.looked.seen[0] : null;
    const shape = seen !== null && seen !== undefined && seen.kind !== 'sound' ? seen.shape : null;
    return { text, denied: false, box: droppedBox(point, shape ?? LANDSCAPE, 0) };
  }
  const plan = planElement(state, item, { ...context, drop: null, point });
  const element =
    typeof plan === 'string' ? undefined : plan.layout.elements.find((e) => e.id === plan.id);
  return { text, denied: false, box: element?.rect ?? null };
}
