/**
 * The panel's section for the curve of the selected keyframe: the curve editor (the timeline's
 * `CurveEditor`, which draws itself for the keyframe selected and hides when none is) with a hint
 * for when there is none.
 */

import { section, note } from './parts.ts';
import type { PanelContext } from './context.ts';

/** The rows of the curve editor. */
export function curveRows(ctx: PanelContext): HTMLElement[] {
  const { curve } = ctx.keys;
  curve.update();
  curve.element.dataset.prop = 'keyframe:curve';
  curve.element.dataset.focusKey = 'keyframe:curve';
  return [
    section('Keyframe curve'),
    curve.element,
    ...(ctx.keys.selection === null
      ? [note('Select a keyframe on the timeline to shape the curve to the next one.')]
      : []),
  ];
}
