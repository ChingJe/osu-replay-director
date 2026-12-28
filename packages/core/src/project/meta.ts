/** What a project's meta may hold, and what a version's name may be. */

import { MAX_PROJECT_TEXT } from '../api-projects.ts';
import type { ProjectMeta, ProjectPlay } from '../api-projects.ts';
import { checkProjectPlay } from '../library/project-play.ts';
import { checkProjectPlays } from './plays.ts';
import { hasControlCharacters } from '../safe-names.ts';
import {
  fail,
  firstProblem,
  integer,
  isMd5Hex,
  isPlainObject,
  list,
  object,
  text,
} from '../field-checks.ts';

/** How long a version's name may be, in characters (after the spaces around it are cut). */
export const PROJECT_NAME_LIMITS = { min: 1, max: 80 } as const;

/** Longest title or subtitle {@link checkProjectMeta} accepts; it keeps {@link MAX_PROJECT_TEXT} of it. */
const MAX_META_TEXT = 2000;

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

/** The plays the meta a newer version wrote names, as far as this version knows their kind. */
export function playsOfNewerMeta(value: unknown): ProjectPlay[] {
  const plays: unknown = isPlainObject(value) ? value.plays : null;
  if (!Array.isArray(plays)) return [];
  return plays.flatMap((play) => {
    let checked: ProjectPlay[] = [];
    firstProblem(() => {
      checked = [checkProjectPlay(play, 'play')];
    });
    return checked;
  });
}

function checkPlayers(value: unknown, plays: number): string[] | null {
  if (plays === 1)
    return value === undefined ? null : fail('meta.players', 'left out for one play');
  const players = list(value, 'meta.players', plays);
  if (players.length !== plays) fail('meta.players', 'one name for each play');
  return players.map((player, index) =>
    text(player, `meta.players[${index}]`, MAX_META_TEXT, 0).slice(0, MAX_PROJECT_TEXT),
  );
}

/**
 * Whether `value` (from the page, or the project's file) is exactly a {@link ProjectMeta}: the
 * problem of the first wrong field, or the meta with the name trimmed and the texts cut to
 * {@link MAX_PROJECT_TEXT}.
 */
export function checkProjectMeta(value: unknown): ProjectMeta | { problem: string } {
  let checked: ProjectMeta | null = null;
  const problem = firstProblem(() => {
    const fields = object(
      value,
      'meta',
      ['name', 'plays', 'title', 'subtitle', 'beatmapMd5', 'durationMs', 'mediaCount', 'createdAt'],
      ['players'],
    );
    if (typeof fields.name !== 'string') fail('meta.name', 'a text');
    const nameProblem = projectNameProblem(fields.name);
    if (nameProblem !== null) fail('meta.name', `a name (${nameProblem})`);
    const plays = checkProjectPlays(fields.plays, 'meta.plays');
    const players = checkPlayers(fields.players, plays.length);
    if (fields.beatmapMd5 !== null && !isMd5Hex(fields.beatmapMd5)) {
      fail('meta.beatmapMd5', 'an MD5 in lower-case hex, or null');
    }
    checked = {
      name: fields.name.trim(),
      plays,
      ...(players === null ? {} : { players }),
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
