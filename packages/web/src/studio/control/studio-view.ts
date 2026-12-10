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
