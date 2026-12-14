/**
 * Which styles a picker offers. A draft of a style folder is a style to choose from only while it
 * is the one in use or one a folder shows now: the versions a folder made before are not on offer.
 */

import type { StyleDefinition, StyleFolderState } from '@ord/core';

/** The ids of the versions the folders in `states` show now. */
export function shownDraftIds(states: readonly StyleFolderState[]): Set<string> {
  return new Set(
    states.flatMap((state) =>
      Object.values(state.versions.find((version) => version.number === state.shown)?.styles ?? {}),
    ),
  );
}

/** `styles` without the drafts that are neither in use (`inUse`) nor shown by a folder (`shown`). */
export function offeredStyles(
  styles: readonly StyleDefinition[],
  inUse: string | null,
  shown: ReadonlySet<string>,
  isDraft: (styleId: string) => boolean,
): StyleDefinition[] {
  return styles.filter((entry) => !isDraft(entry.id) || entry.id === inUse || shown.has(entry.id));
}
