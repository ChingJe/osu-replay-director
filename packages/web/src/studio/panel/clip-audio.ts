/**
 * The panel's rows for a sound clip: its gain, fades, whether a sound file loops, the points of its
 * volume line, and the levels of the game's sound (kept on its track). Every change is an edit of
 * the time line, one step of the history.
 */

import type { AudioClip, AudioTrack, GameStems, TimelineEdit } from '@ord/core/edit';
import { linkedVideoOf } from '@ord/core/edit';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { commitSoundLoop } from '../../project/loop-link.ts';
import { createSwitch } from '../../ui/switch.ts';
import { formRow, numberField } from '../../ui/options-form.ts';
import { formatTenths } from '../../ui/time-format.ts';
import { clipField } from './clip-field.ts';
import { fadeFields, linkFadesRow } from './clip-fades.ts';
import type { PanelContext } from './context.ts';
import { button, section } from './parts.ts';

/** The rows of the clip's sound itself: gain, fades, stems, loop, volume points. */
export function soundRows(ctx: PanelContext, clip: AudioClip): HTMLElement[] {
  const { state } = ctx;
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
      'gain',
    ),
    ...fadeFields(ctx, clip, 'clip'),
    ...linkFadesRow(ctx, clip.id),
  ];
  if (clip.kind === 'media') {
    rows.push(
      formRow(
        'Loop',
        createSwitch({
          label: 'Loop the sound file',
          name: 'clip-loop',
          checked: clip.loop,
          // The sound of a video loops with its pictures: the same step changes all of them. A
          // sound with no picture linked to it only changes itself.
          onChange: (loop) => {
            const video = linkedVideoOf(state.timeline, clip, currentStyles());
            if (video === null) state.edit(set({ loop }));
            else commitSoundLoop(state, video, loop);
          },
        }),
        'loop',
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
        'volumePoint',
      ),
      remove,
    );
  }
  return rows;
}
/** The track's levels of the game's sound (music, hit sounds, effects): one value for every game sound clip on it. */
export function stemRows(
  ctx: PanelContext,
  track: Readonly<AudioTrack>,
  trackName: string,
): HTMLElement[] {
  const { state } = ctx;
  const edit = (key: keyof GameStems, value: number): TimelineEdit => ({
    op: 'setTrack',
    track: track.id,
    patch: { stems: { ...track.stems, [key]: value } },
  });
  return [
    ['musicDb', 'Music'],
    ['hitsoundsDb', 'Hit sounds'],
    ['effectsDb', 'Effects'],
  ].map(([key, label]) => {
    const field = key as keyof GameStems;
    return formRow(
      label!,
      numberField({
        value: track.stems[field],
        name: `track-stem-${key}`,
        unit: 'dB',
        scrub: {
          perPixel: 0.1,
          min: -60,
          max: 24,
          decimals: 1,
          live: (value) => state.previewEdit(edit(field, value)),
          end: () => {
            state.finish(`${label} of ${trackName}`);
          },
          cancel: () => state.cancel(),
        },
        onCommit: (value) => state.edit(edit(field, Math.min(24, Math.max(-60, value)))),
      }),
      `stem:${key}`,
    );
  });
}
