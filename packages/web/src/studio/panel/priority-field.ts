/**
 * The "Priority" field of a video track or group: a whole number from -99 to 99 that draws it in
 * front of (positive) or behind (negative) everything without one; empty or 0 draws it by its
 * place. Dragged, a priority changes by one for every 4 pixels, and the drag passes through 0
 * (blank).
 */

import type { TimelineEdit } from '@ord/core/edit';
import { formRow, numberField } from '../../ui/options-form.ts';
import type { PanelContext } from './context.ts';

export interface PriorityConfig {
  /** The priority now; null: none. */
  readonly value: number | null;
  /** The field's name (`data-field`). */
  readonly name: string;
  /** What the history calls the change. */
  readonly history: string;
  /** The edit that sets the priority (null: none). */
  edit(priority: number | null): TimelineEdit;
}

/** The row of the priority field. */
export function priorityRow(ctx: PanelContext, config: PriorityConfig): HTMLElement {
  const { state } = ctx;
  const stored = (value: number): number | null =>
    Math.round(value) === 0 ? null : Math.round(value);
  return formRow(
    'Priority',
    numberField({
      value: config.value,
      name: config.name,
      scrub: {
        perPixel: 0.25,
        min: -99,
        max: 99,
        decimals: 0,
        live: (value) => state.previewEdit(config.edit(stored(value))),
        end: () => {
          state.finish(config.history);
        },
        cancel: () => state.cancel(),
      },
      onCommit: (value) => state.edit(config.edit(stored(value))),
      onClear: () => state.edit(config.edit(null)),
    }),
  );
}
