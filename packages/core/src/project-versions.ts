/**
 * The versions of a play's project: what a project's meta may hold, how versions are named, and
 * which version of a play is opened by default. A play (a replay, or a difficulty played by
 * Auto) can have any number of projects, each with its own id and name.
 */

import { MAX_PROJECT_TEXT, playKeyOf } from './api-projects.ts';
import type { ProjectMeta, ProjectPlay, ProjectSummary } from './api-projects.ts';
import { isMd5Hex } from './api-library.ts';
import { foldName } from './file-names.ts';
import { fail, firstProblem, integer, list, object, pattern, text } from './field-checks.ts';

/** How long a version's name may be, in characters (after the spaces around it are cut). */
export const PROJECT_NAME_LIMITS = { min: 1, max: 80 } as const;

/** Longest title or subtitle {@link checkProjectMeta} accepts; it keeps {@link MAX_PROJECT_TEXT} of it. */
const MAX_META_TEXT = 2000;

/** The hash of a replay file, as {@link ProjectPlay} names a replay. */
const REPLAY_FILE_HASH = /^[0-9a-f]{32}$/;

// Control characters (C0, DEL and C1) have no place in a name that is shown and kept in a file.
const CONTROL_CHARACTERS = /\p{Cc}/u;

/**
 * What is wrong with `name` as a version's name, for the user; null when it is fine. The spaces
 * around it do not count (a name is kept without them): 1 to 80 characters, no control
 * characters.
 */
export function projectNameProblem(name: string): string | null {
  const trimmed = name.trim();
  const length = Array.from(trimmed).length;
  if (length < PROJECT_NAME_LIMITS.min) return 'The name is empty.';
  if (length > PROJECT_NAME_LIMITS.max) {
    return `The name is longer than ${PROJECT_NAME_LIMITS.max} characters.`;
  }
  if (CONTROL_CHARACTERS.test(trimmed)) return 'The name has a control character in it.';
  return null;
}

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

function checkPlay(value: unknown, path: string): ProjectPlay {
  const fields = object(value, path, ['kind'], ['hash', 'md5']);
  if (fields.kind === 'replay') {
    const replay = object(value, path, ['kind', 'hash']);
    return {
      kind: 'replay',
      hash: pattern(replay.hash, `${path}.hash`, REPLAY_FILE_HASH, 'the 32 hex digits of a replay'),
    };
  }
  if (fields.kind === 'auto') {
    const auto = object(value, path, ['kind', 'md5']);
    if (!isMd5Hex(auto.md5)) fail(`${path}.md5`, 'an MD5 in lower-case hex');
    return { kind: 'auto', md5: auto.md5 };
  }
  return fail(`${path}.kind`, 'replay or auto');
}

/**
 * The strict check of a project's meta (from the page, or the project's file): exactly the
 * fields of {@link ProjectMeta}, a name {@link projectNameProblem} accepts (kept without the
 * spaces around it), one play, whole numbers for the counts. A title or subtitle beyond
 * {@link MAX_PROJECT_TEXT} characters is cut. Returns the problem (the first wrong field, by its
 * path) or the checked meta.
 */
export function checkProjectMeta(value: unknown): ProjectMeta | { problem: string } {
  let checked: ProjectMeta | null = null;
  const problem = firstProblem(() => {
    const fields = object(value, 'meta', [
      'name',
      'plays',
      'title',
      'subtitle',
      'beatmapMd5',
      'durationMs',
      'mediaCount',
      'createdAt',
    ]);
    if (typeof fields.name !== 'string') fail('meta.name', 'a text');
    const nameProblem = projectNameProblem(fields.name);
    if (nameProblem !== null) fail('meta.name', `a name (${nameProblem})`);
    const plays = list(fields.plays, 'meta.plays', 8);
    if (plays.length !== 1) fail('meta.plays', 'a list of exactly one play');
    if (fields.beatmapMd5 !== null && !isMd5Hex(fields.beatmapMd5)) {
      fail('meta.beatmapMd5', 'an MD5 in lower-case hex, or null');
    }
    checked = {
      name: fields.name.trim(),
      plays: plays.map((play, index) => checkPlay(play, `meta.plays[${index}]`)),
      title: text(fields.title, 'meta.title', MAX_META_TEXT, 0).slice(0, MAX_PROJECT_TEXT),
      subtitle: text(fields.subtitle, 'meta.subtitle', MAX_META_TEXT, 0).slice(0, MAX_PROJECT_TEXT),
      beatmapMd5: fields.beatmapMd5,
      durationMs: integer(fields.durationMs, 'meta.durationMs', 0, Number.MAX_SAFE_INTEGER),
      mediaCount: integer(fields.mediaCount, 'meta.mediaCount', 0, Number.MAX_SAFE_INTEGER),
      createdAt: integer(fields.createdAt, 'meta.createdAt', 0, Number.MAX_SAFE_INTEGER),
    };
  });
  return problem === null && checked !== null ? checked : { problem: problem ?? 'unreadable' };
}
