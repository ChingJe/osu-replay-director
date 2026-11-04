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

/** The play a project opens: its difficulty, its replay (null for Auto) and its key. */
export interface ProjectPlay {
  readonly difficulty: IndexedDifficulty;
  readonly replay: IndexedReplay | null;
  /** The project's key: a copy of a play's project is opened by it, not by the play's own. */
  readonly key: string;
}

/**
 * The play `project` opens, or why it cannot be opened yet: `damaged` (its file cannot be read),
 * or `missing` (the replay or the beatmap it was made for is not in the library). A replay is
 * found by its hash whatever source lists it; Auto's difficulty by its MD5 in any set.
 */
export function playOfProject(
  project: Pick<ProjectSummary, 'key' | 'damaged'>,
  index: Pick<LibraryIndex, 'sets' | 'replays'>,
): ProjectPlay | 'damaged' | 'missing' {
  if (project.damaged || project.key === null) return 'damaged';
  const target = parseProjectKey(project.key);
  if (target === null) return 'damaged';
  if (target.kind === 'replay') {
    const replay = index.replays.find((entry) =>
      [entry.id, ...(entry.info.alsoIn ?? [])].some((id) => id.endsWith(`:${target.hash}`)),
    );
    return replay?.difficulty
      ? { difficulty: replay.difficulty, replay, key: project.key }
      : 'missing';
  }
  for (const set of index.sets) {
    const difficulty = set.difficulties.find((entry) => entry.info.md5 === target.md5);
    if (difficulty !== undefined) return { difficulty, replay: null, key: project.key };
  }
  return 'missing';
}
