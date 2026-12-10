/**
 * What the studio shows that is not in the project (the project and its selection live in the
 * studio state and stay when the playback loads again): the timeline's zoom and scroll, the
 * inspector's and the library's scroll and tab, the workspace. The studio hands it over before
 * the playback loads again and takes it back when it is made again, per session and in memory.
 */

import type { InspectorView } from '../panel/inspector.ts';
import type { LibraryView } from '../library/library-panel.ts';
import type { TimelineViewState } from '../timeline/timeline-view.ts';
import type { StudioWorkspace } from '../workspace/workspaces.ts';

export interface StudioView {
  readonly timeline: TimelineViewState;
  readonly inspector: InspectorView;
  readonly library: LibraryView;
  readonly workspace: StudioWorkspace;
}

/** The parts of the studio the user has used since it was made. */
export interface TouchedParts {
  timeline: boolean;
  library: boolean;
  inspector: boolean;
  workspaces: boolean;
}

/** What puts each part of a view back. */
export interface ViewParts {
  /** False while the lanes have no width yet (nothing was changed). */
  timeline(view: StudioView['timeline']): boolean;
  library(view: StudioView['library']): void;
  inspector(view: StudioView['inspector']): void;
  workspace(view: StudioView['workspace']): void;
}

/**
 * Puts back the parts of `view` the user has not used since the studio was made; a used part
 * keeps what they did. False while the lanes have no width yet, with nothing else changed.
 */
export function restoreUntouched(
  view: StudioView,
  touched: Readonly<TouchedParts>,
  parts: ViewParts,
): boolean {
  if (!touched.timeline && !parts.timeline(view.timeline)) return false;
  if (!touched.library) parts.library(view.library);
  if (!touched.inspector) parts.inspector(view.inspector);
  if (!touched.workspaces) parts.workspace(view.workspace);
  return true;
}

/** `pending` with the parts the user has used since taken from `now`. */
export function withTouched(
  pending: StudioView,
  now: StudioView,
  touched: Readonly<TouchedParts>,
): StudioView {
  return {
    timeline: touched.timeline ? now.timeline : pending.timeline,
    inspector: touched.inspector ? now.inspector : pending.inspector,
    library: touched.library ? now.library : pending.library,
    workspace: touched.workspaces ? now.workspace : pending.workspace,
  };
}
