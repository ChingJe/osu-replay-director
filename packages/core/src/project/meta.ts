/**
 * What a project's meta may hold, and what a version's name may be. A play (a replay, or a
 * difficulty played by Auto) can have any number of projects (see `versions.ts`), each
 * with its own id and name.
 */

import { MAX_PROJECT_TEXT } from '../api-projects.ts';
import type { ProjectMeta, ProjectPlay } from '../api-projects.ts';
import { hasControlCharacters } from '../safe-names.ts';
import {
  fail,
  firstProblem,
  integer,
  isMd5Hex,
  isPlainObject,
  list,
  object,
  pattern,
  text,
} from '../field-checks.ts';

/** How long a version's name may be, in characters (after the spaces around it are cut). */
export const PROJECT_NAME_LIMITS = { min: 1, max: 80 } as const;

/** Longest title or subtitle {@link checkProjectMeta} accepts; it keeps {@link MAX_PROJECT_TEXT} of it. */
const MAX_META_TEXT = 2000;

/** The hash of a replay file, as {@link ProjectPlay} names a replay. */
const REPLAY_FILE_HASH = /^[0-9a-f]{32}$/;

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
  if (hasControlCharacters(trimmed)) return 'The name has a control character in it.';
  return null;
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

/** The plays the meta a newer version wrote names, as far as this version knows their kind. */
export function playsOfNewerMeta(value: unknown): ProjectPlay[] {
  const plays: unknown = isPlainObject(value) ? value.plays : null;
  if (!Array.isArray(plays)) return [];
  return plays.flatMap((play) => {
    let checked: ProjectPlay[] = [];
    firstProblem(() => {
      checked = [checkPlay(play, 'play')];
    });
    return checked;
  });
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
