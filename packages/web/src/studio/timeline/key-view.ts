/**
 * The keyframe rows of the timeline: a clip's properties under its track (Position, Scale,
 * Rotation, Opacity, Crop). A row's header has the property's name, the buttons to the previous
 * and next keyframe and the diamond that adds a keyframe at the playhead or deletes the one
 * there; its lane has a region for each clip with a diamond for each keyframe, shaped by its
 * curve.
 */

import { clipEnd } from '@ord/core/edit';
import type { Curve, EditTimeline } from '@ord/core/edit';
import { el } from '../../dom.ts';
import type { TimeAxis } from './axis.ts';
import { curveShape } from './curve.ts';
import { KEY_EPSILON, animatedOf, keyTime, sameKey, toggleState } from './key-model.ts';
import type { KeyOwner, KeyProperty, KeyRef, KeySelection } from './key-model.ts';
import type { TimelineRow } from './model.ts';
import { button, place } from './view-parts.ts';

/** What the keyframe rows read of the timeline's view. */
export interface KeyViewModel {
  readonly timeline: Readonly<EditTimeline>;
  readonly axis: TimeAxis;
  readonly frameMs: number;
  /** Video time of the playhead (the toggles and the neighbours go by it). */
  readonly playhead: number;
  /** The keyframe selected; null for none. */
  readonly keySel: KeySelection | null;
}

type KeyRow = Extract<TimelineRow, { kind: 'keys' }>;

/** The header of a keyframe row. */
export function keyHead(model: KeyViewModel, row: KeyRow): HTMLElement {
  const ownerId = row.of.track.id;
  const target = { 'data-key-of': ownerId, 'data-key-prop': row.property };
  const head = el('div', {
    class: `tl-head tl-head--keys${row.member ? ' tl-head--member-keys' : ''}`,
    attrs: { 'data-keys-head': ownerId },
  });
  head.append(el('span', { class: 'tl-name tl-name--prop', text: row.label }));
  const state = toggleState(model.timeline, row.of, row.property, model.playhead, model.frameMs);
  const toggle = button(
    'key-toggle',
    null,
    state.owner === null
      ? 'Move the playhead onto a clip of this track'
      : state.has
        ? 'Delete the keyframe at the playhead'
        : 'Add a keyframe at the playhead',
    target,
    state.has,
  );
  toggle.disabled = state.owner === null;
  toggle.append(el('i', { class: 'tl-keytoggle' }));
  head.append(
    button('key-prev', 'chevron-left', 'Previous keyframe', target),
    toggle,
    button('key-next', 'chevron-right', 'Next keyframe', target),
  );
  return head;
}

/** A keyframe's diamond. */
function diamond(
  model: KeyViewModel,
  owner: KeyOwner,
  property: KeyProperty,
  key: { id: string; curve: Curve },
  time: number,
): HTMLElement {
  const ref: KeyRef = { owner, property, key: key.id };
  const node = el('i', {
    class: `tl-key tl-key--${curveShape(key.curve)}`,
    attrs: {
      'data-key': key.id,
      'data-key-owner': owner.id,
      'data-key-prop': property,
      'aria-selected': String(model.keySel?.refs.some((entry) => sameKey(entry, ref)) ?? false),
      'data-tip': `Keyframe at ${(time / 1000).toFixed(3)} s`,
    },
  });
  node.style.left = `${model.axis.x(time)}px`;
  return node;
}

/** The lane of a keyframe row. */
export function keyLane(model: KeyViewModel, row: KeyRow): HTMLElement {
  const { timeline, axis } = model;
  const lane = el('div', { class: 'tl-lane tl-lane--keys', attrs: { 'data-lane-keys': 'true' } });
  const { property } = row;
  for (const clip of row.of.track.clips) {
    const owner: KeyOwner = { kind: 'clip', id: clip.id };
    const end = clipEnd(clip, timeline.clockRate);
    lane.append(
      place(
        el('div', {
          class: 'tl-kreg',
          attrs: { 'data-key-region': clip.id },
        }),
        axis.x(clip.start),
        axis.x(end - clip.start),
      ),
    );
    for (const key of animatedOf(timeline, owner, property)?.keys ?? []) {
      const time = keyTime(timeline, owner, key);
      // A keyframe outside its clip (trimmed away) stays in the data but is not shown.
      if (time < clip.start - KEY_EPSILON || time > end + KEY_EPSILON) continue;
      lane.append(diamond(model, owner, property, key, time));
    }
  }
  return lane;
}
