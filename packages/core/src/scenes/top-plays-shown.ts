/**
 * The best scores a results card lists and the pp this play adds, as the card shows them: the
 * player's best scores of the website with the card's own changes on them (`TopPlays`), this play
 * put among them by its pp, and the pp it adds worked out from exactly that list. One rule for the
 * preview, the export and the values a style reads, so that the list on the card and the figure
 * under it never disagree.
 *
 * The weighting is the website's: a player's best scores, best first, count 0.95^n each (the best
 * in full) up to the hundredth, as osu!lazer weighs a player's top performances
 * (`UserTotalPerformanceAggregateHelper`). The pp a play adds is taken as the difference of the two
 * weighted sums: with this play in the list and without it (less the score of the same beatmap it
 * replaces). The bonus pp, which depends only on how many scores the player has, is left as it
 * is: it is an approximation, since a play on a new beatmap raises it slightly (by about 2 pp at
 * most, less the more scores the player has).
 */

import type { OsuScore } from '../api-osu.ts';
import { TOP_PLAYS_SIZE } from '../api-osu.ts';
import type { ReplayGrade } from '../api-library.ts';
import { modAcronyms } from '../mods.ts';
import { placeAmongRows, rowEntries } from '../scores/row-entries.ts';
import type { RowEntry, RowStart } from '../scores/row-entries.ts';
import {
  gradeOfAccuracy,
  modsOfText,
  rowIdOfAdded,
  rowIdOfScore,
  textOfMods,
} from '../scores/score-rows.ts';
import type { RowId } from '../scores/score-rows.ts';
import type { FramedPicture } from '../styles/player-overrides.ts';
import { playerValues } from './player-values.ts';
import type { PlayerValues } from './player-values.ts';
import type { SceneData } from './scene-data.ts';
import { noTopPlays } from './top-plays.ts';
import type { AddedTopPlay, TopPlayEdit, TopPlays } from './top-plays.ts';

/** The weight of each further best score. */
const WEIGHT = 0.95;

/**
 * The weighted sum of best scores' pp, best first, as the website counts them: the n-th counts
 * 0.95^n, and only the first {@link TOP_PLAYS_SIZE} count at all. A score with no pp counts 0.
 */
export function weightedTopPp(pps: readonly (number | null)[]): number {
  let total = 0;
  let weight = 1;
  for (const pp of pps.slice(0, TOP_PLAYS_SIZE)) {
    total += (pp ?? 0) * weight;
    weight *= WEIGHT;
  }
  return total;
}

/** Where a best score comes from: the website's best scores, or a score the user added. */
type TopPlayOrigin = 'website' | 'added';

/** One best score as a card lists it (this play is not one of them: it is `ShownTopPlays.index`). */
export interface ShownTopPlay {
  readonly id: RowId;
  readonly origin: TopPlayOrigin;
  /** The website's score; null for one the user added. */
  readonly score: OsuScore | null;
  readonly title: string | null;
  readonly version: string | null;
  /** The address of the beatmap's cover; null when it has none. */
  readonly coverUrl: string | null;
  /**
   * A picture typed in place of the cover (with no file: no cover at all); absent: the cover is
   * the one at `coverUrl`.
   */
  readonly cover?: FramedPicture;
  /** For a score the user added with no grade of its own, the usual band of its accuracy. */
  readonly grade: ReplayGrade;
  /** As the card writes them (`NM` for none). */
  readonly mods: readonly string[];
  readonly maxCombo: number;
  readonly accuracy: number;
  readonly pp: number | null;
  /** When it was set; null for one the user added until a date is typed for it. */
  readonly endedAt: number | null;
}

/** What a card lists of the best scores, and what this play adds to them. */
export interface ShownTopPlays {
  /** The scores listed, in the order the card draws them, this play not among them. */
  readonly rows: readonly ShownTopPlay[];
  /** Where this play stands among them (from 0); null: it takes no place (it does not count, or it is below the hundredth). */
  readonly index: number | null;
  /** The pp this play adds to the player's total; null when it is not known. */
  readonly gain: number | null;
  /** The profile's pp before this play (the card's own when typed). */
  readonly totalBefore: number | null;
  /** With this play; null when it is not known. */
  readonly totalAfter: number | null;
}

/** A website score as a row. */
function websiteRow(score: OsuScore): ShownTopPlay {
  return {
    id: rowIdOfScore(score),
    origin: 'website',
    score,
    title: score.beatmap?.title ?? null,
    version: score.beatmap?.version ?? null,
    coverUrl: score.beatmap?.coverUrl ?? null,
    grade: score.rank,
    mods: modAcronyms(score.mods),
    maxCombo: score.maxCombo,
    accuracy: score.accuracy,
    pp: score.pp,
    endedAt: score.endedAt,
  };
}

/** A score the user added, with the values it was added with: no difficulty, cover or date. */
function addedRow(added: AddedTopPlay): ShownTopPlay {
  return {
    id: rowIdOfAdded(added),
    origin: 'added',
    score: null,
    title: added.title,
    version: null,
    coverUrl: null,
    grade: added.grade ?? gradeOfAccuracy(added.accuracy),
    mods: typedMods(added.mods),
    maxCombo: added.combo ?? 0,
    accuracy: added.accuracy,
    pp: added.pp,
    endedAt: null,
  };
}

/** The mods a text writes, as a card writes them (`NM` for none). */
function typedMods(text: string): string[] {
  const mods = modsOfText(text);
  return mods.length > 0 ? mods : ['NM'];
}

/** The score of `start` with the values `edit` typed on it. */
function typedRow(start: RowStart<ShownTopPlay, TopPlayOrigin>, edit: TopPlayEdit): ShownTopPlay {
  const row = start.initial;
  const accuracy = edit.accuracy ?? row.accuracy;
  return {
    ...row,
    title: edit.title ?? row.title,
    version: edit.version ?? row.version,
    ...(edit.cover === undefined ? {} : { cover: edit.cover }),
    grade: edit.grade ?? (start.gradeFollowsAccuracy ? gradeOfAccuracy(accuracy) : row.grade),
    mods: edit.mods === undefined ? row.mods : typedMods(edit.mods),
    maxCombo: edit.combo ?? row.maxCombo,
    accuracy,
    pp: edit.pp ?? row.pp,
    endedAt: edit.date ?? row.endedAt,
  };
}

/** One best score of a card's list, listed or left off: what the inspector lists. */
export type TopPlayEntry = RowEntry<ShownTopPlay, TopPlayOrigin>;

/** A score's pp as the list is ranked by it: one with none ranks as 0. */
const ppOf = (row: ShownTopPlay): number => row.pp ?? 0;

/**
 * Every best score of the card, listed or left off: the website's and the scores `own` added,
 * each with what `own` typed on it, best pp first (scores of the same pp keep the order they were
 * in: the website's before the ones added).
 */
function entriesOf(base: readonly ShownTopPlay[], own: Readonly<TopPlays>): TopPlayEntry[] {
  const starts: RowStart<ShownTopPlay, TopPlayOrigin>[] = [
    ...base.map((initial) => ({
      id: initial.id,
      initial,
      origin: 'website' as const,
      automatic: true,
      gradeFollowsAccuracy: false,
    })),
    ...own.added.map((added) => ({
      id: rowIdOfAdded(added),
      initial: addedRow(added),
      origin: 'added' as const,
      automatic: true,
      gradeFollowsAccuracy: added.grade === undefined,
    })),
  ];
  return rowEntries(starts, own.edits, typedRow, ppOf);
}

/** The website's best scores of `data` as rows, in the order the website gave them. */
function websiteRows(data: SceneData): ShownTopPlay[] {
  return data.online?.topPlays.map(websiteRow) ?? [];
}

/**
 * Every best score of the card `data` is made for, listed or left off, best first. A card with
 * none of its own lists the website's, all of them.
 */
export function topPlayEntries(data: SceneData): TopPlayEntry[] {
  return entriesOf(websiteRows(data), noTopPlays(data.topPlays) ? EMPTY : data.topPlays!);
}

const EMPTY: TopPlays = { edits: {}, added: [] };

/** The rows `own` lists: the entries that are listed, cut at the hundredth, which is as far as the weighting goes. */
function listedRows(base: readonly ShownTopPlay[], own: Readonly<TopPlays>): ShownTopPlay[] {
  return entriesOf(base, own)
    .filter((entry) => entry.shown)
    .slice(0, TOP_PLAYS_SIZE)
    .map((entry) => entry.row);
}

/**
 * The pp a play of `pp` adds to a player's total when it stands at `index` among their best
 * scores `others` (best first, without it): the weighted sum with it in the list less the
 * weighted sum without it, where the score of the same beatmap it replaces (`supersededPp`; null
 * when there is none) still counts. The bonus pp is left as it is.
 */
export function playGain(
  others: readonly (number | null)[],
  index: number,
  pp: number,
  supersededPp: number | null,
): number {
  const before = supersededPp === null ? others : [...others, supersededPp].sort(byPp);
  const after = [...others.slice(0, index), pp, ...others.slice(index)];
  return weightedTopPp(after) - weightedTopPp(before);
}

/** Best pp first, a score with none last. */
function byPp(a: number | null, b: number | null): number {
  return (b ?? 0) - (a ?? 0);
}

/** What a card's list and gain are worked out from. */
interface TopPlaysInput {
  /** The website's data of the play; null without it. */
  readonly online: SceneData['online'];
  /** The best scores the card changed; undefined when it changed none. */
  readonly own: Readonly<TopPlays> | undefined;
  /** The pp of this play; null when not known. */
  readonly playPp: number | null;
  /** The player as the card shows them (a typed profile pp and pp gain). */
  readonly player: Readonly<PlayerValues>;
  /** Whether the player's typed values include a profile pp. */
  readonly typedPp: boolean;
}

/** The scores of `online`, as rows. */
function onlineRows(online: NonNullable<SceneData['online']>): ShownTopPlay[] {
  return online.topPlays.map(websiteRow);
}

/**
 * What a card lists of the best scores and what this play adds (see {@link shownTopPlays}), from
 * what it is made of: the one rule, also used where there is no scene data yet (the covers a job
 * is to keep).
 */
export function shownTopPlaysFrom(input: TopPlaysInput): ShownTopPlays {
  const { online, player, playPp, typedPp } = input;
  const own = noTopPlays(input.own) ? undefined : input.own;
  if (online === null) {
    // The website gave no player: what follows from its scores stays empty, but the card's own
    // best scores are the clip's data and are shown; there is no total to add a gain to.
    const rows = own === undefined ? [] : listedRows([], own);
    return { rows, index: null, gain: null, totalBefore: null, totalAfter: null };
  }
  const base = onlineRows(online);
  const dataGain =
    online.totalPpBefore === null || online.totalPpAfter === null
      ? null
      : online.totalPpAfter - online.totalPpBefore;
  if (own === undefined && !typedPp && player.ppGain === null) {
    return {
      rows: base,
      index: online.topPlayIndex,
      gain: dataGain,
      totalBefore: online.totalPpBefore,
      totalAfter: online.totalPpAfter,
    };
  }
  const totalBefore = player.pp;
  const rows = own === undefined ? base : listedRows(base, own);
  let index = online.topPlayIndex;
  let gain = dataGain;
  if (own !== undefined) {
    // The play counts as the data says (the beatmap gives pp, it is no failure, it beats the
    // score it replaces); where it stands depends on the scores the card lists.
    const counted =
      online.countsAs ??
      (online.topPlayIndex !== null && playPp !== null ? { pp: playPp, supersededPp: null } : null);
    if (counted === null) {
      index = null;
      gain = null;
    } else {
      index = placeAmong(rows, counted.pp);
      gain =
        index === null
          ? null
          : playGain(
              rows.map((row) => row.pp),
              index,
              counted.pp,
              counted.supersededPp,
            );
    }
  }
  if (player.ppGain !== null) gain = player.ppGain;
  return {
    rows,
    index,
    gain,
    totalBefore,
    totalAfter: totalBefore === null || gain === null ? null : totalBefore + gain,
  };
}

/**
 * Where a play of `pp` stands among `rows` (from 0; after the website's scores of the same pp and
 * before the scores of that pp the card added); null below the hundredth.
 */
function placeAmong(rows: readonly ShownTopPlay[], pp: number): number | null {
  const at = placeAmongRows(rows, pp, ppOf, (row) => row.origin === 'added');
  return at < TOP_PLAYS_SIZE ? at : null;
}

/**
 * What `data`'s card lists of the best scores and what this play adds. A card with nothing
 * changed (no best scores edited, no profile pp or pp gain typed) shows what the data worked out,
 * exactly; otherwise the list is the card's, this play goes among its scores by its pp, and the
 * pp gain is worked out from them (or is the one typed). A play that is not over takes no place,
 * replaces no score and adds nothing yet.
 */
export function shownTopPlays(data: SceneData): ShownTopPlays {
  if (data.unfinished !== true) return finishedTopPlays(data);
  const online = data.online && { ...data.online, topPlays: topPlaysBefore(data.online) };
  const shown = finishedTopPlays({ ...data, online });
  return { ...shown, index: null, gain: null, totalAfter: null };
}

/** The player's best scores as they are while this play goes on: with the one it replaces, without itself. */
function topPlaysBefore(online: NonNullable<SceneData['online']>): OsuScore[] {
  const { topPlays, replaced, ownRow } = online;
  if (replaced !== undefined) return topPlays.toSpliced(replaced.at, 0, replaced.score);
  return ownRow === undefined ? topPlays : topPlays.toSpliced(ownRow, 1);
}

/** {@link shownTopPlays} as it is once the play is over. */
export function finishedTopPlays(data: SceneData): ShownTopPlays {
  return shownTopPlaysFrom({
    online: data.online,
    own: data.topPlays,
    playPp: data.play.pp,
    player: playerValues(data.player.overrides, {
      name: data.player.name,
      online: data.player.online,
    }),
    typedPp: data.player.overrides !== undefined && Object.hasOwn(data.player.overrides, 'pp'),
  });
}

/** The name a score added with the plus button starts with. */
const NEW_SCORE_TITLE = 'New score';

/**
 * A score for the best scores of `data`'s card as the plus button adds it, named `id` inside the
 * card: it starts with the values of this play (its mods, accuracy, highest combo and grade, and
 * the pp this play goes among the scores by; 0 for a play that has none), without a difficulty, a
 * cover or a date. A score of this play's pp ranks right below it, so adding one leaves this
 * play where it stands.
 */
export function addedTopPlayOfPlay(id: string, data: SceneData): AddedTopPlay {
  const { play } = data;
  return {
    id,
    title: NEW_SCORE_TITLE,
    // As the card writes this play's mods, less its word for none.
    mods: textOfMods(modAcronyms(play.mods).filter((mod) => mod !== 'NM')),
    accuracy: play.accuracy,
    pp: data.online?.countsAs?.pp ?? play.pp ?? 0,
    ...(play.grade === null ? {} : { grade: play.grade }),
    combo: play.maxCombo,
  };
}
