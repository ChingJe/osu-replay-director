/**
 * The rows of the levels of game sound clips (Music, Hit sounds, Effects): the clip's own, or, with
 * several clips selected, one value written to each of them (a row where they differ stays empty
 * and says `Mixed`). Every change is a `setStems` edit, one step of the history.
 */

import type { GameplayAudioClip, GameStems, TimelineEdit } from '@ord/core/edit';
import { formRow, numberField } from '../../ui/options-form.ts';
import type { PanelContext } from './context.ts';

/** The levels, with the name of each row. */
const STEMS: readonly (readonly [keyof GameStems, string])[] = [
  ['musicDb', 'Music'],
  ['hitsoundsDb', 'Hit sounds'],
  ['effectsDb', 'Effects'],
];

/** The rows for the levels of `clips` (the game sound clips of the selection). */
export function stemRows(ctx: PanelContext, clips: readonly GameplayAudioClip[]): HTMLElement[] {
  const { state } = ctx;
  const ids = clips.map((clip) => clip.id);
  const edit = (key: keyof GameStems, value: number): TimelineEdit => ({
    op: 'setStems',
    clips: ids,
    key,
    mode: 'set',
    value,
  });
  return STEMS.map(([key, label]) => {
    const values = clips.map((clip) => clip.stems[key]);
    const mixed = values.some((value) => value !== values[0]);
    const field = numberField({
      value: mixed ? null : (values[0] ?? 0),
      name: `clip-stem-${key}`,
      unit: 'dB',
      scrub: {
        perPixel: 0.1,
        min: -60,
        max: 24,
        decimals: 1,
        live: (value) => state.previewEdit(edit(key, value)),
        end: () => {
          state.finish(`${label} of the game sound`);
        },
        cancel: () => state.cancel(),
      },
      onCommit: (value) => state.edit(edit(key, Math.min(24, Math.max(-60, value)))),
    });
    // The clips differ: the field is empty and says so; typing or dragging sets them all.
    if (mixed) field.querySelector('input')!.placeholder = 'Mixed';
    const row = formRow(label, field, `stem:${key}`);
    if (mixed) {
      row.dataset.mixed = 'true';
      row.dataset.tip = 'The selected clips differ: setting a value sets it for all of them';
    }
    return row;
  });
}
