/**
 * The versions of a play's project: how a copy of a version is named, and which version of a play
 * is opened by default. What a name may be is in `project-meta.ts`.
 */

import { playKeyOf } from './api-projects.ts';
import type { ProjectPlay, ProjectSummary } from './api-projects.ts';
import { foldName } from './file-names.ts';
import { PROJECT_NAME_LIMITS } from './project-meta.ts';

/**
 * The name for a copy of a version called `name`: the first of "<name> 2", "<name> 3", … that no
 * name of `taken` is (case aside, as `foldName` compares). A number that ends `name` is not
 * kept ("Final cut 2" gives "Final cut 3", not "Final cut 2 2"). The result is cut to fit the
 * limit of a name.
 */
export function nextProjectName(name: string, taken: readonly string[]): string {
  const stem = name.trim().replace(/ +\d+$/, '');
  const base = stem === '' ? name.trim() : stem;
  const used = new Set(taken.map(foldName));
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const candidate = `${Array.from(base)
      .slice(0, PROJECT_NAME_LIMITS.max - suffix.length)
      .join('')}${suffix}`;
    if (!used.has(foldName(candidate))) return candidate;
  }
}

/** What a name is called when nothing is left of the text it was made from. */
const UNTITLED = 'Untitled';

/**
 * A name made from `text` (a play's title, say) that {@link projectNameProblem} accepts and no
 * name of `taken` is: the text without its control characters and the spaces around it, cut to
 * the limit of a name ("Untitled" when nothing is left), and, when that is taken, the next free
 * name of {@link nextProjectName}.
 */
export function freeProjectName(text: string, taken: readonly string[]): string {
  const cleaned = Array.from(text.replaceAll(/\p{Cc}/gu, ' ').trim())
    .slice(0, PROJECT_NAME_LIMITS.max)
    .join('')
    .trim();
  const name = cleaned === '' ? UNTITLED : cleaned;
  const used = new Set(taken.map(foldName));
  return used.has(foldName(name)) ? nextProjectName(name, taken) : name;
}

/** The names of the readable versions of `play` among `projects` (those that list the play). */
export function versionNames(projects: readonly ProjectSummary[], play: ProjectPlay): string[] {
  const key = playKeyOf(play);
  return projects.flatMap((project) =>
    !project.damaged && project.meta?.plays.some((listed) => playKeyOf(listed) === key)
      ? [project.meta.name]
      : [],
  );
}

/**
 * The version of `play` a play is opened with: of the projects that list the play and can be
 * read, the one saved last; when saved together, the one made last, then the smaller id, so that
 * the choice does not depend on the order of `projects`. Null when the play has none.
 */
export function latestVersion(
  projects: readonly ProjectSummary[],
  play: ProjectPlay,
): ProjectSummary | null {
  const key = playKeyOf(play);
  let latest: ProjectSummary | null = null;
  for (const project of projects) {
    if (project.damaged || project.meta === null) continue;
    if (!project.meta.plays.some((entry) => playKeyOf(entry) === key)) continue;
    if (latest === null || newer(project, latest)) latest = project;
  }
  return latest;
}

function newer(a: ProjectSummary, b: ProjectSummary): boolean {
  if (a.modifiedAt !== b.modifiedAt) return a.modifiedAt > b.modifiedAt;
  const created = (a.meta?.createdAt ?? 0) - (b.meta?.createdAt ?? 0);
  if (created !== 0) return created > 0;
  return a.id < b.id;
}
