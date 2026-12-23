/**
 * Which scores a leaderboard element lists: all of them (global), those with the mods of the
 * replay, or those with mod combinations the user picks. The osu! website filters by the exact
 * combination but ignores CL, SD and PF, so one combination takes a few requests: with and
 * without HD, and, for a combination with DT, as NC too (the website may list the two apart).
 * SD and PF cannot be asked for or against; whether their scores are kept is decided when the
 * boards are merged. This module works out those requests and the text that names the filter.
 *
 * The filter is stored as the plain option values of the element (`MODS_OPTION_KEYS`), shared by
 * every leaderboard style.
 */

import { acronymsInWrittenOrder } from '../mods.ts';
import type { OptionValue } from '../styles/option-schema.ts';

/**
 * The mods a combination is made of, in the order its text writes them. Other mods change the
 * difficulty too but are only offered through "same as replay".
 */
export const COMBINATION_MODS = ['EZ', 'NF', 'HT', 'HR', 'DT', 'FL', 'SO'] as const;

/** Most combinations a custom filter holds. */
export const MAX_COMBINATIONS = 8;

/** Most requests one leaderboard takes (the API client's limit for one minute). */
export const MAX_LEADERBOARD_REQUESTS = 30;

export const MODS_MODES = ['global', 'replay', 'custom'] as const;
export type LeaderboardModsMode = (typeof MODS_MODES)[number];

/** What the user sees for each mode. */
export const MODS_MODE_LABELS: Readonly<Record<LeaderboardModsMode, string>> = Object.freeze({
  global: 'Global',
  replay: 'Same as replay',
  custom: 'Custom',
});

/** The option keys the filter is stored under (every leaderboard style has them). */
export const MODS_OPTION_KEYS = {
  mode: 'modsMode',
  combos: 'modsCombos',
  hd: 'modsHd',
  sd: 'modsSd',
  pf: 'modsPf',
} as const;

export interface LeaderboardModsFilter {
  mode: LeaderboardModsMode;
  /**
   * The combinations of a custom filter, each written from `COMBINATION_MODS` in their order
   * (`'DT'`, `'HRDT'`); the empty text is NM. No combination twice.
   */
  combos: readonly string[];
  /** Whether to list the scores with HD on top of a combination too (one more request). */
  hd: boolean;
  /** Whether to keep the scores with SD or PF; the website cannot filter them, the merge does. */
  sd: boolean;
  pf: boolean;
}

export const DEFAULT_MODS_FILTER: Readonly<LeaderboardModsFilter> = Object.freeze({
  mode: 'global',
  combos: Object.freeze([] as string[]),
  hd: true,
  sd: true,
  pf: true,
});

/** The mod that does not change the difficulty, which the filter asks for apart. */
const VARIANT_MOD = 'HD';

/** The mods the website filter ignores: they are never sent. */
const IGNORED_MODS: ReadonlySet<string> = new Set(['CL', 'SD', 'PF']);

/**
 * What decides the scores `filter` lists: the fields its mode does not use are set to their
 * defaults (the combinations of a global or replay filter, the switches of a global one), so
 * that two filters that list the same scores are equal.
 */
export function effectiveModsFilter(
  filter: Readonly<LeaderboardModsFilter>,
): LeaderboardModsFilter {
  const { mode } = filter;
  if (mode === 'global') return { ...DEFAULT_MODS_FILTER, combos: [] };
  return { ...filter, combos: mode === 'custom' ? [...filter.combos] : [] };
}

/** The text of a combination as the stored list writes it; NM for none. */
function combinationName(combination: string): string {
  return combination === '' ? 'NM' : combination;
}

/**
 * The combination `text` names, written canonically: NM or the empty text is `''`; otherwise
 * mods from `COMBINATION_MODS`, each once, in their order. Null for anything else.
 */
export function parseCombination(text: string): string | null {
  if (text === 'NM' || text === '') return '';
  if (text.length % 2 !== 0) return null;
  let last = -1;
  for (let i = 0; i < text.length; i += 2) {
    const index = COMBINATION_MODS.indexOf(
      text.slice(i, i + 2) as (typeof COMBINATION_MODS)[number],
    );
    if (index <= last) return null;
    last = index;
  }
  return text;
}

/** `combos` as the one text an option stores them in (NM written out). */
function writeCombos(combos: readonly string[]): string {
  return combos.map(combinationName).join(',');
}

/** The combinations of a stored text: invalid and repeated ones are left out, at most {@link MAX_COMBINATIONS}. */
function readCombos(text: string): string[] {
  const combos: string[] = [];
  for (const part of text.split(',')) {
    const name = part.trim();
    const combination = name === '' ? null : parseCombination(name);
    if (combination === null || combos.includes(combination)) continue;
    combos.push(combination);
    if (combos.length === MAX_COMBINATIONS) break;
  }
  return combos;
}

/** The filter the option values of a leaderboard element hold; what is not valid reads as the default. */
export function modsFilterFromOptions(
  options: Readonly<Record<string, unknown>>,
): LeaderboardModsFilter {
  const mode = MODS_MODES.find((candidate) => candidate === options[MODS_OPTION_KEYS.mode]);
  const combos = options[MODS_OPTION_KEYS.combos];
  const flag = (key: string, fallback: boolean): boolean =>
    typeof options[key] === 'boolean' ? options[key] : fallback;
  return {
    mode: mode ?? DEFAULT_MODS_FILTER.mode,
    combos: typeof combos === 'string' ? readCombos(combos) : [],
    hd: flag(MODS_OPTION_KEYS.hd, DEFAULT_MODS_FILTER.hd),
    sd: flag(MODS_OPTION_KEYS.sd, DEFAULT_MODS_FILTER.sd),
    pf: flag(MODS_OPTION_KEYS.pf, DEFAULT_MODS_FILTER.pf),
  };
}

/** The option values that store `filter`. */
export function modsFilterToOptions(filter: LeaderboardModsFilter): Record<string, OptionValue> {
  return {
    [MODS_OPTION_KEYS.mode]: filter.mode,
    [MODS_OPTION_KEYS.combos]: writeCombos(filter.combos),
    [MODS_OPTION_KEYS.hd]: filter.hd,
    [MODS_OPTION_KEYS.sd]: filter.sd,
    [MODS_OPTION_KEYS.pf]: filter.pf,
  };
}

/** The name of `mods` as a person reads it: in the order players write them, NM for none. */
export function combinationLabel(mods: readonly string[]): string {
  return combinationName(acronymsInWrittenOrder(mods).join(''));
}

/** The mods of a combination text, one acronym each. */
export function modsOfCombination(combination: string): string[] {
  return combination.match(/../g) ?? [];
}

/**
 * The combination "same as replay" asks for: the replay's mods without HD, SD, PF and CL, NC
 * counted as DT; a mod outside the seven stays (the website filters by exactly the combination).
 */
export function replayCombination(replayMods: readonly string[]): string[] {
  const kept = replayMods
    .map((acronym) => acronym.toUpperCase())
    .filter((acronym) => acronym !== VARIANT_MOD && !IGNORED_MODS.has(acronym))
    .map((acronym) => (acronym === 'NC' ? 'DT' : acronym));
  return sortedMods([...new Set(kept)]);
}

/** The place of an acronym in a request's list: the seven, others by name, then HD. */
function requestOrder(acronym: string): [number, string] {
  const base = acronym === 'NC' ? 'DT' : acronym;
  const seven = COMBINATION_MODS.indexOf(base as (typeof COMBINATION_MODS)[number]);
  if (acronym === VARIANT_MOD) return [COMBINATION_MODS.length + 1, ''];
  return seven >= 0 ? [seven, ''] : [COMBINATION_MODS.length, acronym];
}

function sortedMods(mods: string[]): string[] {
  return mods.sort((a, b) => {
    const [ia, na] = requestOrder(a);
    const [ib, nb] = requestOrder(b);
    return ia - ib || na.localeCompare(nb);
  });
}

/**
 * The requests that list the scores of `combination` (acronyms; none for NM): the combination as
 * it is, and as NC where it has DT, each without and (`filter.hd`) with HD. NM without HD is
 * the website's `NM`. SD and PF are not asked for: the website lists them under the plain mods.
 */
export function combinationRequests(
  filter: Pick<LeaderboardModsFilter, 'hd'>,
  combination: readonly string[],
): string[][] {
  const forms = [[...combination]];
  if (combination.includes('DT')) {
    forms.push(combination.map((acronym) => (acronym === 'DT' ? 'NC' : acronym)));
  }
  const requests: string[][] = [];
  for (const form of forms) {
    for (const hd of filter.hd ? [false, true] : [false]) {
      const mods = sortedMods([...form, ...(hd ? [VARIANT_MOD] : [])]);
      requests.push(mods.length === 0 ? ['NM'] : mods);
    }
  }
  return requests;
}

/** The combinations a filter asks for, as acronyms; none for the global one. */
function combinationsOf(
  filter: Readonly<LeaderboardModsFilter>,
  replayMods: readonly string[],
): string[][] {
  if (filter.mode === 'replay') return [replayCombination(replayMods)];
  if (filter.mode === 'custom') return filter.combos.map(modsOfCombination);
  return [];
}

/**
 * Every request the filter names, without the cap. None repeats: a combination is stored once
 * and two combinations never produce the same request.
 */
function allRequests(
  filter: Readonly<LeaderboardModsFilter>,
  replayMods: readonly string[],
): string[][] {
  return combinationsOf(filter, replayMods).flatMap((combination) =>
    combinationRequests(filter, combination),
  );
}

/**
 * The requests for the website that list what `filter` names, none repeated and at most
 * {@link MAX_LEADERBOARD_REQUESTS}; empty for the global leaderboard (which is one request
 * without a filter, and nothing to work out here) and for a custom filter without a combination.
 * `replayMods` are the acronyms of the replay's mods.
 */
export function leaderboardRequests(
  filter: Readonly<LeaderboardModsFilter>,
  replayMods: readonly string[],
): string[][] {
  return allRequests(filter, replayMods).slice(0, MAX_LEADERBOARD_REQUESTS);
}

/**
 * How many requests the filter names before the cap (what the inspector checks a choice
 * against): 1 for the global leaderboard.
 */
export function requestCount(
  filter: Readonly<LeaderboardModsFilter>,
  replayMods: readonly string[],
): number {
  return filter.mode === 'global' ? 1 : allRequests(filter, replayMods).length;
}

/** The combination text of the mods picked (any of {@link COMBINATION_MODS}, in any order). */
export function combinationOf(picked: Iterable<string>): string {
  const set = new Set(picked);
  return COMBINATION_MODS.filter((mod) => set.has(mod)).join('');
}

/**
 * Why `combination` cannot be added to the custom filter `filter`, or null when it can: it is
 * there already, there are {@link MAX_COMBINATIONS} already, or the requests would pass
 * {@link MAX_LEADERBOARD_REQUESTS}.
 */
export function combinationRefusal(
  filter: Readonly<LeaderboardModsFilter>,
  combination: string,
): 'duplicate' | 'full' | 'requests' | null {
  if (filter.combos.includes(combination)) return 'duplicate';
  if (filter.combos.length >= MAX_COMBINATIONS) return 'full';
  const next = { ...filter, mode: 'custom' as const, combos: [...filter.combos, combination] };
  return requestCount(next, []) > MAX_LEADERBOARD_REQUESTS ? 'requests' : null;
}

/**
 * The text of the `leaderboard.filter` value: empty for the global leaderboard, else the
 * combinations joined by ", " (NM written out).
 */
export function modsFilterLabel(
  filter: Readonly<LeaderboardModsFilter>,
  replayMods: readonly string[],
): string {
  return combinationsOf(filter, replayMods).map(combinationLabel).join(', ');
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
export function localRowsFor<Row extends { readonly mods: readonly string[] }>(
  rows: readonly Row[],
  filter: Readonly<LeaderboardModsFilter>,
  replayMods: readonly string[],
): readonly Row[] {
  if (filter.mode === 'global') return rows;
  return rows.filter((row) => modsMatchFilter(row.mods, filter, replayMods));
}
