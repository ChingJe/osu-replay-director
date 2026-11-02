/**
 * The panel's rows that tie a clip to the rest of the time line: the clip it is linked to (and
 * how far out of sync they are), the group its track is in, and, for a picture, its place in the
 * drawing order (the track's priority and the order it is drawn in).
 */

import { clipPlaces, linkOffset } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { formRow, numberField } from '../options-form.ts';
import { clipName, formatOffset } from '../timeline/labels.ts';
import { orderInfos, trackLabel } from '../timeline/model.ts';
import type { PanelContext } from './context.ts';
import { actions, button, note, section } from './parts.ts';

/** The rows of the link of `clipId`: its partner, the offset, Unlink and Move into sync. */
export function linkRows(ctx: PanelContext, clipId: string): HTMLElement[] {
  const { state, elements, frameMs } = ctx;
  const timeline = state.timeline;
  const link = timeline.links.find((entry) => entry.video === clipId || entry.audio === clipId);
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
  const partner = places.get(link.video === clipId ? link.audio : link.video);
  const offset = linkOffset(timeline, link.id) * (link.video === clipId ? 1 : -1);
  const outOfSync = Math.abs(offset) >= frameMs / 2;
  const rows: HTMLElement[] = [
    section('Link'),
    note(
      `Linked to ${
        partner === undefined
          ? 'a clip'
          : `${clipName(partner.clip, elements)} (${
              partner.track.name === ''
                ? trackLabel(partner.kind, partner.trackIndex)
                : partner.track.name
            })`
      }${outOfSync ? `, out of sync by ${formatOffset(offset)}` : ', in sync'}. ` +
        'Moving, trimming, splitting or deleting one does the same to the other; hold Alt to change only this clip.',
    ),
  ];
  const buttons: HTMLElement[] = [
    button('Unlink', 'unlink', () => state.edit({ op: 'unlink', clip: link.video })),
  ];
  if (outOfSync) {
    buttons.unshift(
      button('Move into sync', 'move-into-sync', () =>
        state.edit({ op: 'moveIntoSync', clips: [clipId] }),
      ),
    );
  }
  rows.push(actions(...buttons));
  return rows;
}

/** "In group Cam — select group" for a clip whose track is in a group; nothing otherwise. */
export function groupRow(ctx: PanelContext, clipId: string): HTMLElement[] {
  const { state } = ctx;
  const place = clipPlaces(state.timeline).get(clipId);
  const group = state.timeline.groups.find((entry) => entry.id === place?.track.group);
  if (group === undefined) return [];
  const select = button('Select group', 'select-group', () => {
    state.select({ group: group.id });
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
  const setPriority = (value: number | null): void => {
    state.edit({ op: 'setTrack', track: track.id, patch: { priority: value } });
  };
  return [
    section('Draw order'),
    formRow(
      'Priority',
      numberField({
        value: track.priority,
        name: 'track-priority',
        scrub: {
          perPixel: 0.25,
          min: -99,
          max: 99,
          decimals: 0,
          live: (value) =>
            state.previewEdit({
              op: 'setTrack',
              track: track.id,
              patch: { priority: value === 0 ? null : value },
            }),
          end: () => {
            state.finish(label);
          },
          cancel: () => state.cancel(),
        },
        onCommit: (value) => setPriority(Math.round(value) === 0 ? null : Math.round(value)),
        onClear: () => setPriority(null),
      }),
    ),
    note(
      `${info.tip} Leave the priority blank to draw it by its position (${trackLabel('video', place.trackIndex)}).`,
    ),
  ];
}
