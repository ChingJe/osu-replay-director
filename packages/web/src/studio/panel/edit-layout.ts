/** Edits of the layout made from the property panel. */

import type { StudioState } from '../../project/studio-state.ts';

/** Changes the layout with `change` as one step called `label` (nothing when it comes to the same). */
export function editLayout(
  state: StudioState,
  label: string,
  change: (layout: StudioState['layout']) => StudioState['layout'],
): void {
  const layout = change(state.layout);
  // A field committed twice with the same text (as it is left, and drawn over) is one step.
  if (JSON.stringify(layout) === JSON.stringify(state.layout)) return;
  state.commit({ layout }, label);
}
