/**
 * The panel's rows for a sound clip: its gain, fades, the stems of the game's sound, whether a
 * sound file loops, the points of its volume line, and how the sound is mixed (the clip's gain,
 * its track's volume and the volume of the track's group). Every change is an edit of the time
 * line, one step of the history.
 */

import { clipDuration } from '@ord/core/edit';
import type { AudioClip, AudioTrack, ClipPlace, TimelineEdit } from '@ord/core/edit';
import { createSwitch } from '../../ui/switch.ts';
import { formRow, numberField } from '../options-form.ts';
import { formatTenths } from '../timeline/labels.ts';
import type { PanelContext } from './context.ts';
import { button, infoRow, section } from './parts.ts';

const db = (value: number): string => `${value > 0 ? '+' : ''}${value.toFixed(1)} dB`;

/** A field of a clip's number that is dragged and edited with `setClip`. */
function clipField(
  ctx: PanelContext,
  config: {
    readonly label: string;
    readonly name: string;
    readonly value: number;
    readonly unit: string;
    readonly perPixel: number;
    readonly min: number;
    readonly max: number;
    readonly decimals: number;
    /** The patch for the number as the field shows it. */
    patch(shown: number): TimelineEdit & { op: 'setClip' };
  },
): HTMLElement {
  const { state } = ctx;
  return numberField({
    value: config.value,
    name: config.name,
    unit: config.unit,
    scrub: {
      perPixel: config.perPixel,
      min: config.min,
      max: config.max,
      decimals: config.decimals,
      live: (shown) => state.previewEdit(config.patch(shown)),
      end: () => {
        state.finish(config.label);
      },
      cancel: () => state.cancel(),
    },
    onCommit: (shown) => state.edit(config.patch(shown)),
  });
}

/** The rows of the clip's sound itself: gain, fades, stems, loop, volume points. */
export function soundRows(ctx: PanelContext, clip: AudioClip): HTMLElement[] {
  const { state, frameMs } = ctx;
  const length = clipDuration(clip, state.timeline.clockRate);
  const set = (
    patch: Extract<TimelineEdit, { op: 'setClip' }>['patch'],
  ): TimelineEdit & {
    op: 'setClip';
  } => ({ op: 'setClip', clip: clip.id, patch, alone: true });
  const rows: HTMLElement[] = [
    section('Sound'),
    formRow(
      'Gain',
      clipField(ctx, {
        label: 'Gain of the clip',
        name: 'clip-gain',
        value: clip.gainDb,
        unit: 'dB',
        perPixel: 0.1,
        min: -60,
        max: 24,
        decimals: 1,
        patch: (gainDb) => set({ gainDb }),
      }),
    ),
    formRow(
      'Fade in',
      clipField(ctx, {
        label: 'Fade in of the clip',
        name: 'clip-fade-in',
        value: clip.fadeInMs / 1000,
        unit: 's',
        perPixel: frameMs / 1000,
        min: 0,
        max: length / 1000,
        decimals: 3,
        patch: (seconds) => set({ fadeInMs: Math.round(seconds * 1000) }),
      }),
    ),
    formRow(
      'Fade out',
      clipField(ctx, {
        label: 'Fade out of the clip',
        name: 'clip-fade-out',
        value: clip.fadeOutMs / 1000,
        unit: 's',
        perPixel: frameMs / 1000,
        min: 0,
        max: length / 1000,
        decimals: 3,
        patch: (seconds) => set({ fadeOutMs: Math.round(seconds * 1000) }),
      }),
    ),
  ];
  if (clip.kind === 'gameplayAudio') {
    const stems = clip.stems;
    for (const [key, label] of [
      ['musicDb', 'Music'],
      ['hitsoundsDb', 'Hit sounds'],
      ['effectsDb', 'Effects'],
    ] as const) {
      rows.push(
        formRow(
          label,
          clipField(ctx, {
            label: `${label} of the game's sound`,
            name: `clip-stem-${key}`,
            value: stems[key],
            unit: 'dB',
            perPixel: 0.1,
            min: -60,
            max: 24,
            decimals: 1,
            patch: (value) => set({ stems: { ...stems, [key]: value } }),
          }),
        ),
      );
    }
  }
  if (clip.kind === 'media') {
    rows.push(
      formRow(
        'Loop',
        createSwitch({
          label: 'Loop the sound file',
          name: 'clip-loop',
          checked: clip.loop,
          onChange: (loop) => state.edit(set({ loop })),
        }),
      ),
    );
  }
  rows.push(...volumePointRows(ctx, clip));
  return rows;
}

/** The points of the volume line: each with its time and a field for its level, and Remove. */
function volumePointRows(ctx: PanelContext, clip: AudioClip): HTMLElement[] {
  const { state } = ctx;
  if (clip.volume.length === 0) return [];
  const rows: HTMLElement[] = [section('Volume line')];
  for (const point of clip.volume) {
    const label = 'Volume point';
    const edit = (level: number): TimelineEdit => ({
      op: 'volumePoint',
      clip: clip.id,
      action: { kind: 'move', point: point.id, at: point.at, db: level },
    });
    const remove = button(
      'Remove',
      'volume-point-remove',
      () => {
        state.edit({
          op: 'volumePoint',
          clip: clip.id,
          action: { kind: 'remove', point: point.id },
        });
      },
      'ghost',
    );
    rows.push(
      formRow(
        formatTenths(point.at),
        numberField({
          value: point.db,
          name: `volume-point-${point.id}`,
          unit: 'dB',
          scrub: {
            perPixel: 0.1,
            min: -60,
            max: 24,
            decimals: 1,
            live: (level) => state.previewEdit(edit(level)),
            end: () => {
              state.finish(label);
            },
            cancel: () => state.cancel(),
          },
          onCommit: (level) => state.edit(edit(level)),
        }),
      ),
      remove,
    );
  }
  return rows;
}

/** How the clip's sound is mixed: its gain, the track's volume and mute, the group's volume. */
export function mixRows(
  ctx: PanelContext,
  place: Extract<ClipPlace, { kind: 'audio' }>,
): HTMLElement[] {
  const { state } = ctx;
  const track: AudioTrack = place.track;
  const group = state.timeline.groups.find((entry) => entry.id === track.group);
  const trackName = track.name === '' ? `A${place.trackIndex + 1}` : track.name;
  const label = `Volume of ${trackName}`;
  const edit = (volumeDb: number): TimelineEdit => ({
    op: 'setTrack',
    track: track.id,
    patch: { volumeDb },
  });
  const rows: HTMLElement[] = [
    section('Mix'),
    formRow(
      `Track ${trackName}`,
      numberField({
        value: track.volumeDb,
        name: 'track-volume',
        unit: 'dB',
        scrub: {
          perPixel: 0.1,
          min: -60,
          max: 12,
          decimals: 1,
          live: (value) => state.previewEdit(edit(value)),
          end: () => {
            state.finish(label);
          },
          cancel: () => state.cancel(),
        },
        onCommit: (value) => state.edit(edit(Math.min(12, Math.max(-60, value)))),
      }),
    ),
  ];
  if (group?.kind === 'audio') {
    rows.push(
      infoRow(
        `Group ${group.name}`,
        group.adjust.volumeDb.keys.length > 0 ? 'animated' : db(group.adjust.volumeDb.value),
      ),
    );
  }
  rows.push(
    infoRow(
      'Sound',
      track.muted || (group?.kind === 'audio' && group.muted)
        ? 'muted (not in the video)'
        : `clip ${db(place.clip.gainDb)} + track ${db(track.volumeDb)}`,
    ),
  );
  return rows;
}
