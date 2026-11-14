/**
 * Where files dragged over the timeline would be placed, worked out by placing stand-ins for them
 * on a copy of the project (`placeMedia` returns a new time line and changes nothing), so that what
 * the mark says is what the drop will do. The lengths of the files are not known yet: every stand-in
 * lasts {@link STAND_IN_MS}, and a sound is taken to have one sound track.
 */

import { applyEdit } from '@ord/core/edit';
import type { FileItem, MediaItem, ProjectMediaParams } from '@ord/core/edit';
import type { VideoScene } from '@ord/core';
import { addCustomElement } from '../../project/layout-edit.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { formatClock } from '../../ui/time-format.ts';
import { trackLabel } from '../timeline/model.ts';
import type { DraggedKind } from './drop-kinds.ts';

/** How long the stand-in of a file lasts, ms (also the width of the block shown on the track). */
export const STAND_IN_MS = 5000;

/** What the mark on the timeline shows. */
export type TimelineDropPreview =
  | {
      readonly ok: true;
      /** The sentence of the label: "Place on V2 at 0:41.20". */
      readonly text: string;
      /** Where the first clip goes: an existing track, or null for a new one. */
      readonly track: string | null;
      /** The first clip goes on a track made for it. */
      readonly newTrack: boolean;
    }
  | { readonly ok: false; readonly text: string };

/** What the preview needs of the studio at the moment. */
export interface DropPreviewInput {
  readonly state: StudioState;
  readonly params: ProjectMediaParams;
  /** The scene the monitor shows (the stand-in picture is an element of it). */
  readonly scene: VideoScene;
  readonly kinds: readonly DraggedKind[];
  /** The track under the pointer; null when the pointer is not over one. */
  readonly pointed: string | null;
  /** The video time under the pointer, on a frame, ms. */
  readonly at: number;
}

/** The stand-in of a file of `kind`; `element` is the stand-in picture's id. */
function standIn(kind: DraggedKind, element: string): FileItem {
  if (kind === 'sound') {
    return {
      kind: 'sound',
      asset: { sha256: '0'.repeat(64), type: 'wav', name: 'sound' },
      inPoint: 0,
      duration: STAND_IN_MS,
      sounds: [{ stream: 0 }],
    };
  }
  return { kind: 'element', elementId: element, inPoint: 0, duration: STAND_IN_MS, sounds: [] };
}

/** The word for where a new track goes: "above V4", "below A2", "at the bottom". */
function newTrackWhere(kind: 'video' | 'audio', index: number, count: number): string {
  if (kind === 'video')
    return index === 0 ? 'at the bottom' : `above ${trackLabel('video', index - 1)}`;
  return index === 0
    ? 'at the top'
    : index >= count
      ? 'at the end'
      : `below ${trackLabel('audio', index - 1)}`;
}

/** What is said when the track under the pointer is not the one the clips go on. */
function whyNotPointed(state: StudioState, pointed: string): string {
  const { timeline } = state.committed;
  for (const kind of ['video', 'audio'] as const) {
    const list = kind === 'video' ? timeline.video : timeline.audio;
    const index = list.findIndex((track) => track.id === pointed);
    if (index < 0) continue;
    const label = trackLabel(kind, index);
    return list[index]!.locked ? `${label} is locked → ` : `${label} is busy there → `;
  }
  return '';
}

/**
 * Where `kinds` would be placed from `at`: the track of the first clip and the sentence for the
 * label. Never changes the project.
 */
export function previewTimelineDrop(input: DropPreviewInput): TimelineDropPreview {
  const { state, kinds } = input;
  if (kinds.length === 0) return { ok: false, text: 'Nothing to place' };
  const base = state.committed;
  const added = addCustomElement(base.layout, 'video', input.scene);
  if (added === null) {
    return { ok: false, text: 'The layout has no room for another picture or video' };
  }
  const items = kinds.map((kind) => standIn(kind, added.id));
  const item: MediaItem = items.length === 1 ? items[0]! : { kind: 'row', items };
  const result = applyEdit(
    base.timeline,
    added.layout,
    { op: 'placeMedia', item, at: input.at, track: input.pointed, params: input.params },
    state.editContext(),
  );
  if (!result.ok) return { ok: false, text: result.reason };
  const notes = result.notes!;
  const first = notes.where[0]!;
  const isNew = first.endsWith('(new track)');
  const label = first.replace(' (new track)', '');
  const clip = result.select?.[0];
  const placedOn = [...result.timeline.video, ...result.timeline.audio].find((track) =>
    track.clips.some((entry) => entry.id === clip),
  );
  const kind = label.startsWith('V') ? 'video' : 'audio';
  const list = kind === 'video' ? result.timeline.video : result.timeline.audio;
  const where = isNew
    ? `a new track ${newTrackWhere(
        kind,
        list.findIndex((track) => track.id === placedOn?.id),
        list.length,
      )}`
    : label;
  const why =
    notes.pointedBusy && input.pointed !== null ? whyNotPointed(state, input.pointed) : '';
  const time = formatClock(input.at);
  const text =
    kinds.length > 1
      ? `${why}Place ${kinds.length} files in a row on ${where} from ${time}`
      : `${why}Place on ${where} at ${time}`;
  return { ok: true, text, track: isNew ? null : (placedOn?.id ?? null), newTrack: isNew };
}
