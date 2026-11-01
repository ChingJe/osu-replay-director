/**
 * What the keyframe controls of the timeline do: the diamond of a row's header (add a keyframe at
 * the playhead, or delete the one there), a double-click on a row (add one there), deleting the
 * selected keyframes and shaping their curve. Each is an edit applied through the studio state
 * (one step of the history), or says in the status line why it cannot be.
 */

import type { Curve, EditTimeline } from '@ord/core/edit';
import type { StudioState } from '../studio-state.ts';
import { toggleOwner } from './key-view.ts';
import { keyAt, keyBase, keyEdit } from './key-model.ts';
import type { KeyOwner, KeyProperty, KeySelection } from './key-model.ts';
import type { TimelineRow } from './model.ts';

/** What a keyframe row is of. */
export type KeyTarget = Extract<TimelineRow, { kind: 'keys' }>['of'];

/** The target a header's `data-key-kind` and `data-key-of` name; null when it is gone. */
export function targetOf(
  timeline: Readonly<EditTimeline>,
  kind: string | undefined,
  id: string | undefined,
): KeyTarget | null {
  if (kind === 'group') {
    const group = timeline.groups.find((entry) => entry.id === id);
    return group === undefined ? null : { kind: 'group', group };
  }
  const track = timeline.video.find((entry) => entry.id === id);
  return track === undefined ? null : { kind: 'track', track };
}

/** The selection of the keyframe of `owner`'s `property` at `videoTime`, if there is one. */
export function selectionAt(
  state: StudioState,
  owner: KeyOwner,
  property: KeyProperty,
  videoTime: number,
  frameMs: number,
): KeySelection | null {
  const key = keyAt(state.timeline, owner, property, videoTime, frameMs / 2);
  return key === null ? null : { refs: [{ owner, property, key: key.id }] };
}

/**
 * Adds a keyframe of `property` at video time `videoTime` (its value there: the current one),
 * and returns it selected; null when the edit was refused.
 */
export function addKey(
  state: StudioState,
  owner: KeyOwner,
  property: KeyProperty,
  videoTime: number,
  frameMs: number,
): KeySelection | null {
  const outcome = state.edit(
    keyEdit(owner, property, {
      kind: 'add',
      at: videoTime - keyBase(state.timeline, owner),
    }),
  );
  return outcome.ok ? selectionAt(state, owner, property, videoTime, frameMs) : null;
}

/**
 * The toggle of a row's header: a keyframe at the playhead is deleted, else one is added. Returns
 * the keyframe now selected (the one added), or null.
 */
export function toggleKey(
  state: StudioState,
  of: KeyTarget,
  property: KeyProperty,
  playhead: number,
  frameMs: number,
): KeySelection | null {
  const owner = toggleOwner(state.timeline, of, playhead);
  if (owner === null) {
    state.say('Move the playhead onto a clip of this track');
    return null;
  }
  const there = selectionAt(state, owner, property, playhead, frameMs);
  if (there === null) return addKey(state, owner, property, playhead, frameMs);
  deleteKeys(state, there);
  return null;
}

/** Deletes the keyframes of `selection` (one step). */
export function deleteKeys(state: StudioState, selection: KeySelection): void {
  state.edit(
    selection.refs.map((ref) => keyEdit(ref.owner, ref.property, { kind: 'remove', key: ref.key })),
  );
}

/** Gives every keyframe of `selection` the curve `curve`; with `live` it only shows (a drag in progress). */
export function setCurve(
  state: StudioState,
  selection: KeySelection,
  curve: Curve,
  live: boolean,
): void {
  const edits = selection.refs.map((ref) =>
    keyEdit(ref.owner, ref.property, { kind: 'setCurve', key: ref.key, curve }),
  );
  if (live) state.previewEdit(edits);
  else state.edit(edits);
}
