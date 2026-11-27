/**
 * What the library's song preview follows: the beatmap of what is selected, whichever tab is
 * shown (the selected difficulty, the selected replay's difficulty, the selected project's
 * difficulty). Pure.
 */

import type { ProjectSummary } from '@ord/core';
import { beatmapSetFileUrl } from '../../library/files.ts';
import type { LibraryTab } from '../../library/filter.ts';
import type {
  IndexedDifficulty,
  IndexedReplay,
  LibraryIndex,
} from '../../library/library-index.ts';
import { playOfProject } from '../projects/projects-model.ts';

/** What is selected on each tab (null for none). */
export interface Selected {
  readonly tab: LibraryTab;
  /** The difficulty selected on the beatmaps tab. */
  readonly difficulty: IndexedDifficulty | null;
  readonly replay: Pick<IndexedReplay, 'difficulty'> | null;
  readonly project: Pick<ProjectSummary, 'id' | 'meta' | 'damaged'> | null;
  readonly index: Pick<LibraryIndex, 'sets' | 'replays'>;
}

/** The difficulty whose song the preview plays; null when nothing is selected or its beatmap is not in the library. */
export function previewDifficulty(selected: Selected): IndexedDifficulty | null {
  switch (selected.tab) {
    case 'beatmaps':
      return selected.difficulty;
    case 'replays':
      return selected.replay?.difficulty ?? null;
    case 'projects': {
      if (selected.project === null) return null;
      const play = playOfProject(selected.project, selected.index);
      return typeof play === 'string' ? null : play.difficulty;
    }
  }
}

/** The song to stream and where its preview starts; null when the difficulty has no audio. */
export function previewOf(
  difficulty: IndexedDifficulty | null,
): { url: string; previewTime: number } | null {
  const audio = difficulty?.info.audio;
  if (difficulty === null || audio === undefined || audio === null) return null;
  return {
    url: beatmapSetFileUrl(difficulty.setId, audio),
    previewTime: difficulty.info.previewTime,
  };
}
