/**
 * The projects tab apart from the DOM: which projects the search box keeps, and the play a
 * project opens (a replay, or a difficulty played by Auto) when its beatmap is in the library.
 */

import type { ProjectSummary } from '@ord/core';
import { foldName } from '@ord/core';
import type { IndexedDifficulty, IndexedReplay, LibraryIndex } from '../library/library-index.ts';
import { parseProjectKey } from '../studio/project.ts';

/** The projects whose title or subtitle holds every word of `search` (case aside, as the library's search). */
export function matchingProjects(
  projects: readonly ProjectSummary[],
  search: string,
): ProjectSummary[] {
  const words = foldName(search)
    .split(/\s+/)
    .filter((word) => word !== '');
  if (words.length === 0) return [...projects];
  return projects.filter((project) => {
    const text = foldName(`${project.title} ${project.subtitle}`);
    return words.every((word) => text.includes(word));
  });
}

/** The play a project opens: its difficulty, and its replay (null for Auto). */
export interface ProjectPlay {
  readonly difficulty: IndexedDifficulty;
  readonly replay: IndexedReplay | null;
}

/**
 * The play `project` opens, or why it cannot be opened yet: `damaged` (its file cannot be read),
 * or `missing` (the replay or the beatmap it was made for is not in the library).
 */
export function playOfProject(
  project: Pick<ProjectSummary, 'key' | 'damaged'>,
  index: Pick<LibraryIndex, 'sets' | 'replays'>,
): ProjectPlay | 'damaged' | 'missing' {
  if (project.damaged || project.key === null) return 'damaged';
  const target = parseProjectKey(project.key);
  if (target === null) return 'damaged';
  if (target.kind === 'replay') {
    const replay = index.replays.find((entry) => entry.id === target.replayId);
    return replay?.difficulty ? { difficulty: replay.difficulty, replay } : 'missing';
  }
  const set = index.sets.find((entry) => entry.id === target.setId);
  const difficulty = set?.difficulties.find((entry) => entry.info.filename === target.filename);
  return difficulty === undefined ? 'missing' : { difficulty, replay: null };
}
