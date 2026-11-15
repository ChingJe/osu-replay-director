/**
 * The panel's rows that tie a clip to the rest of the time line: the clips it is linked to, the
 * group its track is in, and, for a picture, its place in the
 * drawing order (the track's priority and the order it is drawn in).
 */

import { clipPlaces, linkOf } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { selectGroupClips } from '../timeline/actions.ts';
import { clipName } from '../timeline/labels.ts';
import { orderInfos, trackLabel } from '../timeline/model.ts';
import type { PanelContext } from './context.ts';
import { actions, button, note, section, withTip } from './parts.ts';
import { priorityRow } from './priority-field.ts';

/** The rows of the link of `clipId`: the clips it is linked to, and Unlink. */
export function linkRows(ctx: PanelContext, clipId: string): HTMLElement[] {
  const { state, elements } = ctx;
  const timeline = state.timeline;
  const link = linkOf(timeline, clipId);
  const places = clipPlaces(timeline);
  const place = places.get(clipId);
  if (place === undefined) return [];
  if (link === undefined) {
    const element = place.kind === 'video' && place.clip.kind === 'element' ? place.clip : null;
    const silent = element !== null && elements.get(element.elementId)?.type === 'video';
    return [
      section('Link'),
      note(silent ? 'Silent — no linked sound.' : 'Not linked to another clip.'),
    ];
  }
  const names = link.clips.flatMap((id) => {
    const partner = id === clipId ? undefined : places.get(id);
    if (partner === undefined) return [];
    const track =
      partner.track.name === '' ? trackLabel(partner.kind, partner.trackIndex) : partner.track.name;
    return [`${clipName(partner.clip, elements)} (${track})`];
  });
  return [
    withTip(
      section('Link'),
      'Moving, trimming, splitting or deleting one does the same to the others (hold Alt to change only this clip). They are not selected: this panel and the monitor act on the selection only.',
    ),
    note(`Linked to ${names.join(', ')}.`),
    actions(button('Unlink', 'unlink', () => state.edit({ op: 'unlink', clips: [clipId] }))),
  ];
}

/**
 * "In group Cam — select group" for a clip whose track is in a group; nothing otherwise: the
 * button selects every clip of the group's tracks.
 */
export function groupRow(ctx: PanelContext, clipId: string): HTMLElement[] {
  const { state } = ctx;
  const place = clipPlaces(state.timeline).get(clipId);
  const group = state.timeline.groups.find((entry) => entry.id === place?.track.group);
  if (group === undefined) return [];
  const select = button('Select group', 'select-group', () => {
    selectGroupClips(state, group.id, false);
  });
  return [
    el('div', { class: 'studio-note studio-note--row' }, [
      el('span', { text: `In group ${group.name}` }),
      select,
    ]),
  ];
}

/**
 * The drawing order of a picture's track: where it is drawn among the video tracks, and its
 * priority (blank draws it by its position).
 */
export function drawOrderRows(ctx: PanelContext, clipId: string): HTMLElement[] {
  const { state } = ctx;
  const place = clipPlaces(state.timeline).get(clipId);
  if (place === undefined || place.kind !== 'video') return [];
  const track = place.track;
  const info = orderInfos(state.timeline).get(track.id);
  if (info === undefined) return [];
  const label = `Priority of ${track.name === '' ? trackLabel('video', place.trackIndex) : track.name}`;
  return [
    section('Draw order'),
    withTip(
      priorityRow(ctx, {
        value: track.priority,
        name: 'track-priority',
        history: label,
        edit: (priority) => ({ op: 'setTrack', track: track.id, patch: { priority } }),
      }),
      `${info.tip} Leave the priority blank to draw it by its position (${trackLabel('video', place.trackIndex)}).`,
    ),
  ];
}
