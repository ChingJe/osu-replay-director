/**
 * The keyframe rows of the timeline: a clip's properties under its track (Position, Scale,
 * Rotation, Opacity, Crop) and a group's adjustments under its row. A row's header has the
 * property's name, the buttons to the previous and next keyframe and the diamond that adds a
 * keyframe at the playhead or deletes the one there; its lane has a region for each clip (or one
 * for the whole video, for a group) with a diamond for each keyframe, shaped by its curve.
 * Clips and groups share this code: only the time base of the keyframes differs.
 */

import { clipEnd } from '@ord/core/edit';
import type { Curve, EditTimeline, Group } from '@ord/core/edit';
import { el } from '../../dom.ts';
import type { TimeAxis } from './axis.ts';
import { curveShape } from './curve.ts';
import {
  KEY_EPSILON,
  animatedOf,
  clipAtTime,
  groupProperties,
  keyAt,
  keySpan,
  keyTime,
  neighbourKeyTime,
  sameKey,
} from './key-model.ts';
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

/** The owner a row's toggle acts on at `time`: the clip of its track under it, or its group. */
export function toggleOwner(
  timeline: Readonly<EditTimeline>,
  of: KeyRow['of'],
  time: number,
): KeyOwner | null {
  if (of.kind === 'group') return { kind: 'group', id: of.group.id };
  const id = clipAtTime(timeline, of.track.clips, time);
  return id === null ? null : { kind: 'clip', id };
}

/** What a row's keyframe toggle shows at the playhead: whom it acts on, and whether a keyframe is there. */
export function toggleState(
  timeline: Readonly<EditTimeline>,
  of: KeyRow['of'],
  property: KeyProperty,
  playhead: number,
  frameMs: number,
): { owner: KeyOwner | null; has: boolean } {
  const owner = toggleOwner(timeline, of, playhead);
  if (owner === null) return { owner, has: false };
  return { owner, has: keyAt(timeline, owner, property, playhead, frameMs / 2) !== null };
}

/** The header of a keyframe row. */
export function keyHead(model: KeyViewModel, row: KeyRow): HTMLElement {
  const ownerId = row.of.kind === 'group' ? row.of.group.id : row.of.track.id;
  const target = { 'data-key-of': ownerId, 'data-key-prop': row.property ?? '' };
  const head = el('div', {
    class: `tl-head tl-head--keys${row.member ? ' tl-head--member-keys' : ''}`,
    attrs: { 'data-keys-head': ownerId },
  });
  head.append(el('span', { class: 'tl-name tl-name--prop', text: row.label }));
  if (row.property === null) return head;
  const state = toggleState(model.timeline, row.of, row.property, model.playhead, model.frameMs);
  const toggle = button(
    'key-toggle',
    null,
    state.owner === null
      ? 'Move the playhead onto a clip of this track'
      : state.has
        ? 'Delete the keyframe at the playhead'
        : 'Add a keyframe at the playhead',
    { ...target, 'data-key-kind': row.of.kind },
    state.has,
  );
  toggle.disabled = state.owner === null;
  toggle.append(el('i', { class: 'tl-keytoggle' }));
  head.append(
    button('key-prev', 'chevron-left', 'Previous keyframe', {
      ...target,
      'data-key-kind': row.of.kind,
    }),
    toggle,
    button('key-next', 'chevron-right', 'Next keyframe', {
      ...target,
      'data-key-kind': row.of.kind,
    }),
  );
  return head;
}

/** A keyframe's diamond. `with` lists the other keys that move with it (a thin group row). */
function diamond(
  model: KeyViewModel,
  owner: KeyOwner,
  property: KeyProperty,
  key: { id: string; curve: Curve },
  time: number,
  together: string,
): HTMLElement {
  const ref: KeyRef = { owner, property, key: key.id };
  const node = el('i', {
    class: `tl-key tl-key--${curveShape(key.curve)}`,
    attrs: {
      'data-key': key.id,
      'data-key-owner': owner.id,
      'data-key-owner-kind': owner.kind,
      'data-key-prop': property,
      'data-key-with': together,
      'aria-selected': String(model.keySel?.refs.some((entry) => sameKey(entry, ref)) ?? false),
      'data-tip': `Keyframe at ${(time / 1000).toFixed(3)} s`,
    },
  });
  node.style.left = `${model.axis.x(time)}px`;
  return node;
}

/** The keys of a group's adjustments at one instant of video time. */
interface Instant {
  time: number;
  keys: { property: KeyProperty; id: string; curve: Curve }[];
}

/** The keys of every adjustment of `group`, grouped by instant of video time. */
function groupInstants(model: KeyViewModel, group: Readonly<Group>): Instant[] {
  const owner: KeyOwner = { kind: 'group', id: group.id };
  const instants: Instant[] = [];
  for (const { id: property } of groupProperties(group)) {
    for (const key of animatedOf(model.timeline, owner, property)?.keys ?? []) {
      const time = keyTime(model.timeline, owner, key);
      const same = instants.find((entry) => Math.abs(entry.time - time) <= KEY_EPSILON);
      const item = { property, id: key.id, curve: key.curve };
      if (same === undefined) instants.push({ time, keys: [item] });
      else same.keys.push(item);
    }
  }
  return instants.sort((a, b) => a.time - b.time);
}

/** The lane of a keyframe row. */
export function keyLane(model: KeyViewModel, row: KeyRow): HTMLElement {
  const { timeline, axis } = model;
  const lane = el('div', { class: 'tl-lane tl-lane--keys', attrs: { 'data-lane-keys': 'true' } });
  if (row.of.kind === 'group') {
    const owner: KeyOwner = { kind: 'group', id: row.of.group.id };
    const end = keySpan(timeline, owner).end;
    lane.append(
      place(
        el('div', {
          class: 'tl-kreg',
          attrs: { 'data-key-region': owner.id, 'data-key-region-kind': 'group' },
        }),
        0,
        axis.x(end),
      ),
    );
    if (row.property === null) {
      for (const instant of groupInstants(model, row.of.group)) {
        const first = instant.keys[0]!;
        lane.append(
          diamond(
            model,
            owner,
            first.property,
            { id: first.id, curve: first.curve },
            instant.time,
            instant.keys.map((entry) => `${entry.property}:${entry.id}`).join(','),
          ),
        );
      }
      return lane;
    }
    for (const key of animatedOf(timeline, owner, row.property)?.keys ?? []) {
      lane.append(diamond(model, owner, row.property, key, key.at, ''));
    }
    return lane;
  }
  const property = row.property!;
  for (const clip of row.of.track.clips) {
    const owner: KeyOwner = { kind: 'clip', id: clip.id };
    const end = clipEnd(clip, timeline.clockRate);
    lane.append(
      place(
        el('div', {
          class: 'tl-kreg',
          attrs: { 'data-key-region': clip.id, 'data-key-region-kind': 'clip' },
        }),
        axis.x(clip.start),
        axis.x(end - clip.start),
      ),
    );
    for (const key of animatedOf(timeline, owner, property)?.keys ?? []) {
      const time = keyTime(timeline, owner, key);
      // A keyframe outside its clip (trimmed away) stays in the data but is not shown.
      if (time < clip.start - KEY_EPSILON || time > end + KEY_EPSILON) continue;
      lane.append(diamond(model, owner, property, key, time, ''));
    }
  }
  return lane;
}

/** Where the previous or next keyframe of the row's property is from the playhead; null for none. */
export function neighbourOf(
  model: Pick<KeyViewModel, 'timeline' | 'playhead' | 'frameMs'>,
  of: KeyRow['of'],
  property: KeyProperty,
  direction: -1 | 1,
): number | null {
  const half = model.frameMs / 2;
  if (of.kind === 'group') {
    return neighbourKeyTime(
      model.timeline,
      { kind: 'group', id: of.group.id },
      property,
      model.playhead,
      direction,
      half,
    );
  }
  let found: number | null = null;
  for (const clip of of.track.clips) {
    const at = neighbourKeyTime(
      model.timeline,
      { kind: 'clip', id: clip.id },
      property,
      model.playhead,
      direction,
      half,
    );
    if (at === null) continue;
    if (found === null || (direction < 0 ? at > found : at < found)) found = at;
  }
  return found;
}
