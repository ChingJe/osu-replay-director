/**
 * The versions of a play's project: how a copy of a version is named, and which version of a play
 * is opened by default. What a name may be is in `meta.ts`.
 */

import { playKeyOf } from './ids.ts';
import type { ProjectPlay, ProjectSummary } from '../api-projects.ts';
import { foldName } from '../file-names.ts';
import { PROJECT_NAME_LIMITS, projectNameProblem } from './meta.ts';
import { stripControlCharacters } from '../safe-names.ts';
import type { FrameShape } from '../styles/reference-frame.ts';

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

const VERTICAL_SUFFIX = ' (Vertical)';
const VERTICAL_END = /\s*\(vertical\)(?: \d{1,3})?\s*$/i;

/**
 * The name of the vertical version made from the one called `name`: the name with "(Vertical)"
 * after it (once, when it ends so already), a number too when a name of `taken` is that already. A long name is cut before the
 * words are added, so that they always show.
 */
export function verticalVersionName(name: string, taken: readonly string[]): string {
  const stem = Array.from(freeVersionName(name.replace(VERTICAL_END, ''), []))
    // Room for a number of up to three digits after the words.
    .slice(0, PROJECT_NAME_LIMITS.max - VERTICAL_SUFFIX.length - 4)
    .join('')
    .trim();
  return freeVersionName(`${stem}${VERTICAL_SUFFIX}`, taken);
}

// Room for a number of up to three digits after the words.
const COMPARISON_ROOM = PROJECT_NAME_LIMITS.max - 4;

function cutName(text: string, length: number): string {
  return Array.from(freeVersionName(text, [])).slice(0, length).join('').trim();
}

function against(who: string): string {
  return ` (vs ${cutName(who, COMPARISON_ROOM / 2)})`;
}

/**
 * The name of the version made from `name` that compares its play with `opponent`'s, numbered when
 * `taken` has it. "(Vertical)" and `name`'s own opponent (`current`) are left out where it ends so.
 */
export function comparisonVersionName(
  name: string,
  opponent: string,
  taken: readonly string[],
  current?: string,
): string {
  const suffix = against(opponent);
  const stem = withoutEnd(name.replace(VERTICAL_END, ''), current && against(current));
  return freeVersionName(
    `${cutName(stem, COMPARISON_ROOM - Array.from(suffix).length)}${suffix}`,
    taken,
  );
}

/**
 * The name of a comparison called `name` once its opponent `was` is `now`, "(Vertical)" kept; null
 * when the name does not end with who it compared with, as a name the user gave.
 */
export function opponentChangedName(
  name: string,
  was: string,
  now: string,
  taken: readonly string[],
): string | null {
  const vertical = VERTICAL_END.exec(name);
  const head = vertical === null ? name : name.slice(0, vertical.index);
  const stem = withoutEnd(head, against(was));
  if (stem === head) return null;
  const compared = comparisonVersionName(stem, now, vertical === null ? taken : []);
  return vertical === null ? compared : verticalVersionName(compared, taken);
}

function withoutEnd(name: string, end: string | undefined): string {
  if (end === undefined || end === '') return name;
  const numbered = /^(.*\)) \d{1,3}$/su.exec(name)?.[1];
  for (const whole of numbered === undefined ? [name] : [name, numbered]) {
    if (foldName(whole.slice(-end.length)) === foldName(end)) return whole.slice(0, -end.length);
  }
  return name;
}

/** Whether `project` is grouped under the play with the key `key`: its first play is that one. */
function isVersionOf({ plays }: { readonly plays: readonly ProjectPlay[] }, key: string): boolean {
  const [first] = plays;
  return first !== undefined && playKeyOf(first) === key;
}

/**
 * The readable versions of `play` among `projects` (those whose first play it is), the one saved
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
      (project) => !project.damaged && project.meta !== null && isVersionOf(project.meta, key),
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

export function shapeOfVersion(version: Pick<ProjectSummary, 'shape'>): FrameShape {
  return version.shape ?? 'horizontal';
}

/** The version of `play` alone (no second play) in `shape` that was saved last; null when it has none. */
export function latestOfShape(
  projects: readonly ProjectSummary[],
  play: ProjectPlay,
  shape: FrameShape,
): ProjectSummary | null {
  const alone = versionsOf(projects, play).filter(({ meta }) => meta?.plays.length === 1);
  return alone.find((version) => shapeOfVersion(version) === shape) ?? null;
}

/**
 * The version of `play` a play is opened with: the horizontal one saved last, or the vertical
 * one saved last when there is no horizontal one. A version with a second play is opened only when
 * it is asked for. Null when there is none.
 */
export function defaultVersion(
  projects: readonly ProjectSummary[],
  play: ProjectPlay,
): ProjectSummary | null {
  return latestOfShape(projects, play, 'horizontal') ?? latestOfShape(projects, play, 'vertical');
}

/**
 * Whether the version `play` would be opened with is a project of a newer version of the
 * application, which this one cannot open.
 */
export function savedByNewer(projects: readonly ProjectSummary[], play: ProjectPlay): boolean {
  const key = playKeyOf(play);
  const own = defaultVersion(projects, play);
  return projects.some((project) => {
    if (project.newer === undefined || !isVersionOf(project.newer, key)) return false;
    if (own === null) return true;
    return shapeOfVersion(project) === shapeOfVersion(own)
      ? project.modifiedAt > own.modifiedAt
      : shapeOfVersion(project) === 'horizontal';
  });
}

function newer(a: ProjectSummary, b: ProjectSummary): boolean {
  if (a.modifiedAt !== b.modifiedAt) return a.modifiedAt > b.modifiedAt;
  const created = (a.meta?.createdAt ?? 0) - (b.meta?.createdAt ?? 0);
  if (created !== 0) return created > 0;
  return a.id < b.id;
}
