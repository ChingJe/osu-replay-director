/** A number field of a clip that is dragged and typed into and edits it with `setClip`. */

import type { TimelineEdit } from '@ord/core/edit';
import { numberField } from '../../ui/options-form.ts';
import type { PanelContext } from './context.ts';

export function clipField(
  ctx: PanelContext,
  config: {
    /** The history's name for a drag of the field. */
    readonly label: string;
    readonly name: string;
    readonly value: number;
    readonly unit: string;
    readonly perPixel: number;
    readonly min: number;
    readonly max: number;
    readonly decimals: number;
    /** The edit for the number as the field shows it. */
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
