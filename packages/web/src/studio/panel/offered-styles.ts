/**
 * Which styles a picker offers. A draft of a style folder is a style to choose from only while it
 * is the one in use or the one a folder shows now to a clip that is not in that folder: the
 * versions a folder made before are not on offer, and a clip of a folder is offered no other
 * version than its own (the folder's row steps through them).
 */

import { shapeOfStyle, suitsPlays } from '@ord/core';
import type { StyleDefinition, StyleFolderState, VideoKind } from '@ord/core';
import { shownStyles } from '../../project/style-link-states.ts';

/**
 * The ids of the versions the folders in `states` show now, leaving out the folder that has
 * `inUse` among its versions: a clip in it has the version it is drawn in, also while the version
 * the folder shows is still being loaded.
 */
export function shownDraftIds(
  states: readonly StyleFolderState[],
  inUse: string | null,
): Set<string> {
  const others = states.filter(
    (state) => inUse === null || !Object.values(state.families).some((ids) => ids.includes(inUse)),
  );
  return new Set(others.flatMap((state) => Object.values(shownStyles(state))));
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

/** What is told of a style that was not put on the clips because of the videos it is made for. */
export function otherVideoNote(
  name: string,
  style: Readonly<StyleDefinition>,
  video: VideoKind,
): string {
  if (!suitsPlays(style, video.twoPlays)) {
    return `${name} is a style for videos of ${video.twoPlays ? 'one play' : 'two plays'}.`;
  }
  const videos = shapeOfStyle(style) === 'vertical' ? 'vertical (9:16)' : 'horizontal (16:9)';
  return `${name} is a style for ${videos} videos.`;
}
