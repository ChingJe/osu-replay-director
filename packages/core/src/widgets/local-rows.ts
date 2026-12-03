/**
 * The replays of the library as rows of a leaderboard (`Scores from` Local or Both): the other
 * plays of the difficulty the user has, whichever client recorded them or where they came from
 * (stable, lazer, imported), read from what each replay's file says. They are data of the play,
 * loaded once for it and shared by the clips that list them; a clip that lists them changes
 * nothing of them (what it types for a row is the clip's own, see `BoardRows`).
 *
 * A row is named by its replay's content (`r:` and the start of the file's SHA-256), so the same
 * replay in two sources is one row, and what was typed for a row stays with it.
 */

import type { ReplayInfo, ReplayRank } from '../api-library.ts';
import { fail, integer, list, number, object, oneOf, pattern, text } from '../field-checks.ts';
import { REPLAY_RANKS, rankOfGrade, replayAccuracy, replayHitCounts } from '../grades.ts';
import { parseLibraryId } from '../library/ids.ts';
import { hasSilverGrades } from '../mods.ts';
import { computeGrade } from '../rules/stable/scoring.ts';
import type { RulesClient } from '../types.ts';
import type { RowId } from './board-rows.ts';
import { replayCombination } from './leaderboard-filter.ts';
import type { LeaderboardModsFilter } from './leaderboard-filter.ts';

/** Where a local replay was found: imported into the application, or read from an osu! installation. */
export type LocalRowSource = 'imported' | 'stable' | 'lazer';

/** One replay of the difficulty, as the board lists it; the values are those of the replay's file. */
export interface LocalRow {
  /** `r:` and the start of the replay file's SHA-256. */
  id: RowId;
  /** The player the replay names. */
  name: string;
  source: LocalRowSource;
  /** The client that recorded it: `score` is in that client's units. */
  client: RulesClient;
  /** The total score as that client shows it. */
  score: number;
  /** 0–1. */
  accuracy: number;
  combo: number;
  misses: number;
  /** The mods' acronyms, Classic (which only marks a stable replay) left out. */
  mods: string[];
  grade: ReplayRank;
  /** The pp the library worked out for the replay; null for a play that has none (or not yet). */
  pp: number | null;
  /**
   * The website's score the replay was downloaded for: the website's own row of that score is
   * the same play, listed once when both are listed.
   */
  scoreId?: number;
}

/** What a set of local rows may hold. */
export const LOCAL_ROW_LIMITS = Object.freeze({
  /** The most rows of one difficulty read from the library. */
  rows: 500,
  name: 40,
  mods: 16,
  score: Object.freeze({ min: 0, max: 99_999_999_999 }),
  combo: Object.freeze({ min: 0, max: 99_999 }),
  misses: Object.freeze({ min: 0, max: 99_999 }),
  pp: Object.freeze({ min: 0, max: 100_000 }),
  scoreId: Object.freeze({ min: 1, max: Number.MAX_SAFE_INTEGER }),
});

/** The name a replay that names no player is listed under. */
export const UNKNOWN_PLAYER = 'Unknown player';

/** The start of a replay file's SHA-256, as a row's id carries it. */
const CONTENT_ID = /^[0-9a-f]{8,64}$/;

/** A local row's id. */
const LOCAL_ID = /^r:[0-9a-f]{8,64}$/;

/** A mod's acronym. */
const ACRONYM = /^[A-Z0-9]{1,3}$/;

const SOURCES: readonly LocalRowSource[] = ['imported', 'stable', 'lazer'];

/** The content id of the library id `id` (the part after the source); null for a malformed id. */
function contentIdOf(id: string): string | null {
  const parsed = parseLibraryId(id);
  return parsed !== null && CONTENT_ID.test(parsed.id) ? parsed.id : null;
}

/** The name a replay is listed under: what it names, at most {@link LOCAL_ROW_LIMITS}`.name` characters. */
function nameOf(info: Pick<ReplayInfo, 'playerName'>): string {
  const name = (info.playerName ?? '').replaceAll('\0', '').trim();
  if (name === '') return UNKNOWN_PLAYER;
  return Array.from(name).slice(0, LOCAL_ROW_LIMITS.name).join('');
}

/** The grade of a replay: the one its file carries, else the one its judgement counts give. */
function gradeOf(info: ReplayInfo): ReplayRank {
  return info.rank ?? rankOfGrade(computeGrade(replayHitCounts(info), hasSilverGrades(info.mods)));
}

/** A replay of the library as a row; null for one whose id is not the content id of a file. */
function localRowOf(info: ReplayInfo): LocalRow | null {
  const parsed = parseLibraryId(info.id);
  if (parsed === null || !CONTENT_ID.test(parsed.id) || parsed.source === 'builtin') return null;
  const pp = info.pp;
  return {
    id: `r:${parsed.id}`,
    name: nameOf(info),
    source: parsed.source,
    client: info.client,
    score: info.score,
    accuracy: replayAccuracy(info),
    combo: info.maxCombo,
    misses: info.counts.miss,
    mods: info.mods.map((mod) => mod.acronym.toUpperCase()).filter((mod) => mod !== 'CL'),
    grade: gradeOf(info),
    pp: typeof pp === 'number' && Number.isFinite(pp) ? pp : null,
    ...(info.apiScoreId === undefined ? {} : { scoreId: info.apiScoreId }),
  };
}

/**
 * The local rows of the replays `replays` that were played on the difficulty `md5`, except the one
 * `playedId` names (the replay being shown: it is the play itself, not another one): each replay
 * once however many sources have it, at most {@link LOCAL_ROW_LIMITS}`.rows` of them, in the order
 * given (the library lists the newest first).
 */
export function localRowsOf(
  replays: readonly ReplayInfo[],
  md5: string,
  playedId: string | null,
): LocalRow[] {
  const played = playedId === null ? null : contentIdOf(playedId);
  const rows: LocalRow[] = [];
  const seen = new Set<string>();
  for (const info of replays) {
    if (info.beatmapMd5 !== md5) continue;
    const row = localRowOf(info);
    if (row === null || seen.has(row.id)) continue;
    seen.add(row.id);
    // The id after the source is the file's own whatever the source, so the replay being played
    // is found under any of the sources that list it.
    if (played !== null && row.id === `r:${played}`) continue;
    rows.push(row);
    if (rows.length === LOCAL_ROW_LIMITS.rows) break;
  }
  return rows;
}

/** A mods combination as one comparable text: the acronyms in the order the filter writes them. */
function combinationKey(mods: readonly string[]): string {
  return replayCombination(mods).join('');
}

/**
 * Whether a play with `mods` is one the mods filter `filter` lists, as the website's boards are
 * made: its combination (HD, SD, PF and Classic apart, NC as DT) is one the filter names, and a
 * play with HD, SD or PF is kept only where the filter keeps them. `replayMods`: what "Same as
 * replay" names.
 */
export function modsMatchFilter(
  mods: readonly string[],
  filter: Readonly<LeaderboardModsFilter>,
  replayMods: readonly string[],
): boolean {
  if (filter.mode === 'global') return true;
  const has = (acronym: string): boolean => mods.some((mod) => mod.toUpperCase() === acronym);
  if (!filter.sd && has('SD')) return false;
  if (!filter.pf && has('PF')) return false;
  if (!filter.hd && has('HD')) return false;
  const wanted =
    filter.mode === 'replay'
      ? [combinationKey(replayMods)]
      : filter.combos.map((combination) => combinationKey(combination.match(/../g) ?? []));
  return wanted.includes(combinationKey(mods));
}

/** The rows of `rows` the mods filter lists (see {@link modsMatchFilter}). */
export function localRowsFor(
  rows: readonly LocalRow[],
  filter: Readonly<LeaderboardModsFilter>,
  replayMods: readonly string[],
): readonly LocalRow[] {
  if (filter.mode === 'global') return rows;
  return rows.filter((row) => modsMatchFilter(row.mods, filter, replayMods));
}

/** What an export job keeps of the local replays: the values of the rows, not the files. */
export interface ExportLocal {
  rows: LocalRow[];
}

/** Throws `Invalid` at the first field of `value` that is not a `LocalRow`; returns its id. */
function checkLocalRow(value: unknown, path: string): string {
  const fields = object(
    value,
    path,
    [
      'id',
      'name',
      'source',
      'client',
      'score',
      'accuracy',
      'combo',
      'misses',
      'mods',
      'grade',
      'pp',
    ],
    ['scoreId'],
  );
  const id = pattern(fields.id, `${path}.id`, LOCAL_ID, 'r: and the start of a file’s SHA-256');
  text(fields.name, `${path}.name`, LOCAL_ROW_LIMITS.name);
  oneOf(fields.source, `${path}.source`, SOURCES);
  oneOf(fields.client, `${path}.client`, ['stable', 'lazer']);
  const { score, combo, misses, pp, scoreId } = LOCAL_ROW_LIMITS;
  integer(fields.score, `${path}.score`, score.min, score.max);
  number(fields.accuracy, `${path}.accuracy`, 0, 1);
  integer(fields.combo, `${path}.combo`, combo.min, combo.max);
  integer(fields.misses, `${path}.misses`, misses.min, misses.max);
  oneOf(fields.grade, `${path}.grade`, REPLAY_RANKS);
  if (fields.pp !== null) number(fields.pp, `${path}.pp`, pp.min, pp.max);
  if (fields.scoreId !== undefined) {
    integer(fields.scoreId, `${path}.scoreId`, scoreId.min, scoreId.max);
  }
  for (const [index, mod] of list(fields.mods, `${path}.mods`, LOCAL_ROW_LIMITS.mods).entries()) {
    pattern(mod, `${path}.mods[${index}]`, ACRONYM, 'a mod acronym');
  }
  return id;
}

/** Throws `Invalid` at the first field of `value` that is not an `ExportLocal`; no row twice. */
export function checkExportLocal(value: unknown, path: string): void {
  const fields = object(value, path, ['rows']);
  const seen = new Set<string>();
  for (const [index, row] of list(fields.rows, `${path}.rows`, LOCAL_ROW_LIMITS.rows).entries()) {
    const id = checkLocalRow(row, `${path}.rows[${index}]`);
    if (seen.has(id)) fail(`${path}.rows[${index}].id`, 'different from the rows before');
    seen.add(id);
  }
}
