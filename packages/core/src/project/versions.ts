/**
 * The versions of a play's project: how a copy of a version is named, and which version of a play
 * is opened by default. What a name may be is in `meta.ts`.
 */

import { playKeyOf } from './ids.ts';
import type { ProjectPlay, ProjectSummary } from '../api-projects.ts';
import { foldName } from '../file-names.ts';
import { PROJECT_NAME_LIMITS, projectNameProblem } from './meta.ts';
import { stripControlCharacters } from '../safe-names.ts';

/**
 * The name for a copy of a version called `name`: the first of "<name> 2", "<name> 3", … that no
 * name of `taken` is (case aside, as `foldName` compares). A number that ends `name` is not
 * kept ("Final cut 2" gives "Final cut 3", not "Final cut 2 2"). The result is cut to fit the
 * limit of a name.
 */
export function nextVersionName(name: string, taken: readonly string[]): string {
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

/**
 * What is wrong with `name` as the name of a version, for the user; null when it is fine. The
 * name must be one {@link projectNameProblem} accepts and no other version of the play
 * (`taken`: their names) may have it, case aside, as the file store compares.
 */
export function versionNameProblem(name: string, taken: readonly string[]): string | null {
  const problem = projectNameProblem(name);
  if (problem !== null) return problem;
  const trimmed = name.trim();
  const key = foldName(trimmed);
  return taken.some((other) => foldName(other) === key)
    ? `‘${trimmed}’ is already a version of this replay.`
    : null;
}

/** What a name is called when nothing is left of the text it was made from. */
const UNTITLED = 'Untitled';

/**
 * A name made from `text` (a play's title, say) that {@link projectNameProblem} accepts and no
 * name of `taken` is: the text without its control characters and the spaces around it, cut to
 * the limit of a name ("Untitled" when nothing is left), and, when that is taken, the next free
 * name of {@link nextVersionName}.
 */
export function freeVersionName(text: string, taken: readonly string[]): string {
  const cleaned = Array.from(stripControlCharacters(text, { replacement: ' ' }).trim())
    .slice(0, PROJECT_NAME_LIMITS.max)
    .join('')
    .trim();
  const name = cleaned === '' ? UNTITLED : cleaned;
  const used = new Set(taken.map(foldName));
  return used.has(foldName(name)) ? nextVersionName(name, taken) : name;
}

/**
 * The readable versions of `play` among `projects` (those that list the play), the one saved
 * last first; versions saved together go by the one made last, then the smaller id, so that the
 * order does not depend on the order of `projects`.
 */
export function versionsOf(
  projects: readonly ProjectSummary[],
  play: ProjectPlay,
): ProjectSummary[] {
  const key = playKeyOf(play);
  return projects
    .filter(
      (project) =>
        !project.damaged &&
        project.meta !== null &&
        project.meta.plays.some((entry) => playKeyOf(entry) === key),
    )
    .sort((a, b) => (newer(a, b) ? -1 : newer(b, a) ? 1 : 0));
}

/** The names of `versions` that can be read, other than the one with the id `except`. */
export function namesOf(
  versions: readonly ProjectSummary[],
  except: string | null = null,
): string[] {
  return versions.flatMap((entry) =>
    entry.meta === null || entry.id === except ? [] : [entry.meta.name],
  );
}

/** The names of the readable versions of `play` among `projects`. */
export function versionNames(projects: readonly ProjectSummary[], play: ProjectPlay): string[] {
  return namesOf(versionsOf(projects, play));
}

/**
 * The version of `play` a play is opened with: of the projects that list the play and can be
 * read, the one saved last (see {@link versionsOf}). Null when the play has none.
 */
export function latestVersion(
  projects: readonly ProjectSummary[],
  play: ProjectPlay,
): ProjectSummary | null {
  return versionsOf(projects, play)[0] ?? null;
}

/** Whether `play` was saved last in a project of a newer version, which this one cannot open. */
export function savedByNewer(projects: readonly ProjectSummary[], play: ProjectPlay): boolean {
  const key = playKeyOf(play);
  const since = latestVersion(projects, play)?.modifiedAt ?? -1;
  return projects.some(
    (project) =>
      project.modifiedAt > since &&
      project.newer?.plays.some((entry) => playKeyOf(entry) === key) === true,
  );
}

function newer(a: ProjectSummary, b: ProjectSummary): boolean {
  if (a.modifiedAt !== b.modifiedAt) return a.modifiedAt > b.modifiedAt;
  const created = (a.meta?.createdAt ?? 0) - (b.meta?.createdAt ?? 0);
  if (created !== 0) return created > 0;
  return a.id < b.id;
}
