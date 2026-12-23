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

import type { ReplayInfo, ReplayGrade } from '../api-library.ts';
import { replayGradeOf, replayAccuracy, replayHitCounts } from '../grades.ts';
import { parseLibraryId } from '../library/ids.ts';
import { changedRate, changedRateAcronyms, hasSilverGrades } from '../mods.ts';
import { computeGrade } from '../rules/stable/scoring.ts';
import type { RulesClient } from '../types.ts';
import type { RowId } from './board-rows.ts';

/** The ways a replay can have been found, as {@link LocalRowSource} lists them. */
export const LOCAL_ROW_SOURCES: readonly LocalRowSource[] = ['imported', 'stable', 'lazer'];

/**
 * Where a local replay was found: imported into the application, or read from an osu!
 * installation.
 */
export type LocalRowSource = 'imported' | 'stable' | 'lazer';

/**
 * One replay of the difficulty, as the board lists it; the values are those of the replay's file.
 */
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
  /** The acronyms among `mods` set to a rate of their own (`DT(1.3x)`); absent: none. */
  rateMods?: string[];
  /** The clock rate the mods run at when it is one of their own (`rateMods`); absent: the usual one. */
  rate?: number;
  grade: ReplayGrade;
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
  rate: Object.freeze({ min: 0.1, max: 10 }),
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

/** The content id of the library id `id` (the part after the source); null for a malformed id. */
function contentIdOf(id: string): string | null {
  const parsed = parseLibraryId(id);
  return parsed !== null && CONTENT_ID.test(parsed.id) ? parsed.id : null;
}

/**
 * The name a replay is listed under: what it names, at most {@link LOCAL_ROW_LIMITS}`.name`
 * characters.
 */
function nameOf(info: Pick<ReplayInfo, 'playerName'>): string {
  const name = (info.playerName ?? '').replaceAll('\0', '').trim();
  if (name === '') return UNKNOWN_PLAYER;
  return Array.from(name).slice(0, LOCAL_ROW_LIMITS.name).join('');
}

/** The grade of a replay: the one its file carries, else the one its judgement counts give. */
function gradeOf(info: ReplayInfo): ReplayGrade {
  return (
    info.rank ?? replayGradeOf(computeGrade(replayHitCounts(info), hasSilverGrades(info.mods)))
  );
}

/** What two player names are compared by: the name without surrounding spaces, in lower case. */
export function playerNameKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * The players of `known` by {@link playerNameKey} of their name, for `LeaderboardSource.players`;
 * where two share a key the first listed stands.
 */
export function playersByName(
  known: Iterable<{ readonly name: string; readonly userId: number }>,
): Map<string, number> {
  const players = new Map<string, number>();
  for (const { name, userId } of known) {
    const key = playerNameKey(name);
    if (!players.has(key)) players.set(key, userId);
  }
  return players;
}

/** `rateMods` and `rate` of a row whose mods include some set to a rate of their own; nothing otherwise. */
function rateModsOf(mods: ReplayInfo['mods']): { rateMods?: string[]; rate?: number } {
  const rates = changedRateAcronyms(mods).filter((mod) => mod !== 'CL');
  const rate = changedRate(mods);
  return rates.length === 0 || rate === null ? {} : { rateMods: rates, rate };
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
    ...rateModsOf(info.mods),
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

/** What an export job keeps of the local replays: the values of the rows, not the files. */
export interface ExportLocal {
  rows: LocalRow[];
}
