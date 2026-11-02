/**
 * The property panel for the selections that are no single clip, group or nothing: several clips
 * ("N items", with Disable all, Delete all and Link), tracks (a track's name, flags, volume or
 * priority), and a stretch of empty time on a track.
 */

import { clipPlaces } from '@ord/core/edit';
import type { AudioTrack, VideoTrack } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { createSwitch } from '../../ui/switch.ts';
import { formRow, numberField } from '../options-form.ts';
import { clipName, formatLength, formatTenths } from '../timeline/labels.ts';
import { groupSelection } from '../timeline/actions.ts';
import { orderInfos, trackLabel } from '../timeline/model.ts';
import type { PanelContext } from './context.ts';
import { actions, button, head, infoRow, note } from './parts.ts';

/** Several clips selected (Ctrl+click): who they are, and what can be done to all of them. */
export function multiPanel(ctx: PanelContext, clips: readonly string[]): HTMLElement[] {
  const { state, elements } = ctx;
  const places = clipPlaces(state.timeline);
  const found = clips.flatMap((id) => {
    const place = places.get(id);
    return place === undefined ? [] : [place];
  });
  const rows: HTMLElement[] = [head('Selection', `${found.length} items`)];
  for (const place of found) {
    rows.push(
      infoRow(
        place.track.name === '' ? trackLabel(place.kind, place.trackIndex) : place.track.name,
        clipName(place.clip, elements),
      ),
    );
  }
  const buttons: HTMLElement[] = [
    button('Disable all', 'disable-all', () => {
      state.edit({ op: 'setEnabled', clips: [...clips], enabled: false, alone: false });
    }),
    button('Enable all', 'enable-all', () => {
      state.edit({ op: 'setEnabled', clips: [...clips], enabled: true, alone: false });
    }),
    button('Delete all', 'delete-all', () => {
      if (state.edit({ op: 'delete', clips: [...clips], alone: false }).ok) state.selectClip(null);
    }),
  ];
  const videos = found.filter((place) => place.kind === 'video');
  const sounds = found.filter((place) => place.kind === 'audio');
  if (videos.length === 1 && sounds.length === 1) {
    buttons.push(
      button('Link', 'link-pair', () => {
        state.edit({ op: 'link', video: videos[0]!.clip.id, audio: sounds[0]!.clip.id });
      }),
    );
  }
  rows.push(actions(...buttons));
  return rows;
}

/** A track selected by its header, and where it is in its list. */
type TrackEntry =
  | { kind: 'video'; index: number; track: VideoTrack }
  | { kind: 'audio'; index: number; track: AudioTrack };

/** One or more tracks selected by their headers. */
export function trackPanel(ctx: PanelContext, tracks: readonly string[]): HTMLElement[] {
  const { state } = ctx;
  const timeline = state.timeline;
  const found: TrackEntry[] = tracks.flatMap((id): TrackEntry[] => {
    const video = timeline.video.findIndex((track) => track.id === id);
    if (video >= 0) return [{ kind: 'video', index: video, track: timeline.video[video]! }];
    const audio = timeline.audio.findIndex((track) => track.id === id);
    return audio >= 0 ? [{ kind: 'audio', index: audio, track: timeline.audio[audio]! }] : [];
  });
  if (found.length === 0) return [];
  if (found.length > 1) {
    return [
      head('Selection', `${found.length} tracks`),
      ...found.map((entry) =>
        infoRow(trackLabel(entry.kind, entry.index), entry.track.name || 'Track'),
      ),
      actions(
        button('Group', 'group-tracks', () => {
          groupSelection(state);
        }),
      ),
      note('Group gathers tracks of one kind in a folder you can move, hide and adjust together.'),
    ];
  }
  const entry = found[0]!;
  const { track } = entry;
  const label = trackLabel(entry.kind, entry.index);
  const name = el('input', {
    attrs: {
      type: 'text',
      value: track.name,
      maxlength: '40',
      'aria-label': 'Track name',
      'data-field': 'track-name',
    },
  });
  name.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') name.blur();
  });
  name.addEventListener('change', () => {
    state.edit({ op: 'setTrack', track: track.id, patch: { name: name.value.trim() } });
  });
  const flag = (
    text: string,
    key: 'locked' | 'hidden' | 'disabled' | 'muted',
    checked: boolean,
  ): HTMLElement =>
    formRow(
      text,
      createSwitch({
        label: text,
        name: `track-${key}`,
        checked,
        onChange: (value) =>
          state.edit({ op: 'setTrack', track: track.id, patch: { [key]: value } }),
      }),
    );
  const rows: HTMLElement[] = [
    head(entry.kind === 'video' ? 'Video track' : 'Audio track', `${label} ${track.name}`.trim()),
    formRow('Name', el('label', { class: 'input input--sm' }, [name])),
    flag('Locked', 'locked', track.locked),
  ];
  if (entry.kind === 'video' && track.kind === 'video') {
    const info = orderInfos(timeline).get(track.id);
    rows.push(flag('Hidden', 'hidden', track.hidden), flag('Disabled', 'disabled', track.disabled));
    const set = (value: number | null): void => {
      state.edit({ op: 'setTrack', track: track.id, patch: { priority: value } });
    };
    rows.push(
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
              state.finish(`Priority of ${label}`);
            },
            cancel: () => state.cancel(),
          },
          onCommit: (value) => set(Math.round(value) === 0 ? null : Math.round(value)),
          onClear: () => set(null),
        }),
      ),
    );
    if (info !== undefined) rows.push(note(info.tip));
  } else if (track.kind === 'audio') {
    rows.push(
      flag('Muted', 'muted', track.muted),
      formRow(
        'Volume',
        numberField({
          value: track.volumeDb,
          name: 'track-volume',
          unit: 'dB',
          scrub: {
            perPixel: 0.1,
            min: -60,
            max: 12,
            decimals: 1,
            live: (value) =>
              state.previewEdit({ op: 'setTrack', track: track.id, patch: { volumeDb: value } }),
            end: () => {
              state.finish(`Volume of ${label}`);
            },
            cancel: () => state.cancel(),
          },
          onCommit: (value) =>
            state.edit({
              op: 'setTrack',
              track: track.id,
              patch: { volumeDb: Math.min(12, Math.max(-60, value)) },
            }),
        }),
      ),
    );
  }
  rows.push(infoRow('Clips', String(track.clips.length)));
  return rows;
}

/** A stretch of empty time on a track, selected: its length, closing it, why it cannot be closed. */
export function gapPanel(ctx: PanelContext): HTMLElement[] {
  const { state } = ctx;
  const gap = state.selected.gap;
  if (gap === null) return [];
  const timeline = state.timeline;
  const index = timeline.video.findIndex((track) => track.id === gap.track);
  const kind = index >= 0 ? 'video' : 'audio';
  const at = index >= 0 ? index : timeline.audio.findIndex((track) => track.id === gap.track);
  return [
    head('Empty space', `${formatLength(gap.end - gap.start)} on ${trackLabel(kind, at)}`),
    infoRow('From', formatTenths(gap.start)),
    infoRow('To', formatTenths(gap.end)),
    actions(
      button('Close gap', 'close-gap', () => {
        state.edit({ op: 'closeGap', track: gap.track, at: gap.start });
      }),
    ),
    note(
      'Closing the gap pulls the clips after it earlier. If a locked track or a link stops that, the status line says what.',
    ),
  ];
}
