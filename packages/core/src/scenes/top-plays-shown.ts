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
import type { ReplayRank } from '../api-library.ts';
import { modAcronyms } from '../mods.ts';
import { STYLE_PACK_LIMITS } from '../style-packs/limits.ts';
import { TOP_PLAYS_PICTURE_ROWS, topPlayWindow } from './scene-charts.ts';
import { topPlayRank } from './scene-pictures.ts';
import { gradeOfAccuracy } from '../widgets/board-row-entries.ts';
import { modsOfText } from '../widgets/board-rows.ts';
import type { RowId } from '../widgets/board-rows.ts';
import { playerValues } from './player-values.ts';
import type { PlayerValues } from './player-values.ts';
import type { SceneData } from './scene-data.ts';
import { noTopPlays, topPlayIdOfAdded, topPlayIdOfScore } from './top-plays.ts';
import type { TopPlays } from './top-plays.ts';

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

/** One best score as a card lists it (this play is not one of them: it is `ShownTopPlays.index`). */
export interface ShownTopPlay {
  readonly id: RowId;
  /** Where it comes from: the website's best scores, or a score the user added. */
  readonly origin: 'website' | 'added';
  /** The website's score; null for one the user added. */
  readonly score: OsuScore | null;
  readonly title: string | null;
  readonly version: string | null;
  /** The address of the beatmap's cover; null when it has none. */
  readonly coverUrl: string | null;
  /** For a score the user added, the usual band of its accuracy (there are no judgements to give it one). */
  readonly grade: ReplayRank;
  /** As the card writes them (`NM` for none). */
  readonly mods: readonly string[];
  readonly maxCombo: number;
  readonly accuracy: number;
  readonly pp: number | null;
  /** When it was set; null for one the user added. */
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
    id: topPlayIdOfScore(score),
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

/** The mods a text writes, as a card writes them (`NM` for none). */
function typedMods(text: string): string[] {
  const mods = modsOfText(text);
  return mods.length > 0 ? mods : ['NM'];
}

/** One best score of a card's list, listed or left off: what the inspector lists. */
export interface TopPlayEntry {
  readonly id: RowId;
  readonly origin: 'website' | 'added';
  /** The score as the card lists it when it is listed: what the card typed is on it. */
  readonly row: ShownTopPlay;
  /** The score as its source gives it, before what was typed; null for one the user added. */
  readonly source: ShownTopPlay | null;
  /** Whether the card lists it. */
  readonly shown: boolean;
  /** Whether it is listed when nothing was typed: every one is. */
  readonly automatic: true;
  /** Whether a value of the score was typed (the tick alone is not one). */
  readonly edited: boolean;
}

/**
 * Every best score of the card, listed or left off: the website's with what `own` typed on them
 * and the scores `own` added, best pp first (a tie keeps the order they were in).
 */
function entriesOf(base: readonly ShownTopPlay[], own: Readonly<TopPlays>): TopPlayEntry[] {
  const entries: TopPlayEntry[] = base.map((source) => {
    const edit = own.edits[source.id];
    const typed = edit !== undefined && Object.keys(edit).some((key) => key !== 'shown');
    return {
      id: source.id,
      origin: 'website',
      row:
        edit === undefined
          ? source
          : {
              ...source,
              title: edit.title ?? source.title,
              mods: edit.mods === undefined ? source.mods : typedMods(edit.mods),
              accuracy: edit.accuracy ?? source.accuracy,
              pp: edit.pp ?? source.pp,
            },
      source,
      shown: edit?.shown ?? true,
      automatic: true,
      edited: typed,
    };
  });
  for (const added of own.added) {
    const id = topPlayIdOfAdded(added);
    entries.push({
      id,
      origin: 'added',
      row: {
        id,
        origin: 'added',
        score: null,
        title: added.title,
        version: null,
        coverUrl: null,
        grade: gradeOfAccuracy(added.accuracy),
        mods: typedMods(added.mods),
        maxCombo: 0,
        accuracy: added.accuracy,
        pp: added.pp,
        endedAt: null,
      },
      source: null,
      shown: own.edits[id]?.shown ?? true,
      automatic: true,
      edited: false,
    });
  }
  // Array.prototype.sort is stable: equal pp keep the order they were listed in.
  return entries.sort((a, b) => (b.row.pp ?? 0) - (a.row.pp ?? 0));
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
  if (online === null) {
    return { rows: [], index: null, gain: null, totalBefore: null, totalAfter: null };
  }
  const own = noTopPlays(input.own) ? undefined : input.own;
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

/** Where a play of `pp` stands among `rows` (from 0; after the scores of the same pp); null below the hundredth. */
function placeAmong(rows: readonly ShownTopPlay[], pp: number): number | null {
  const found = rows.findIndex((row) => (row.pp ?? 0) < pp);
  const at = found < 0 ? rows.length : found;
  return at < TOP_PLAYS_SIZE ? at : null;
}

/**
 * What `data`'s card lists of the best scores and what this play adds. A card with nothing
 * changed (no best scores edited, no profile pp or pp gain typed) shows what the data worked out,
 * exactly; otherwise the list is the card's, this play goes among its scores by its pp, and the
 * pp gain is worked out from them (or is the one typed).
 */
export function shownTopPlays(data: SceneData): ShownTopPlays {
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

/**
 * The addresses of the covers a card draws of the scores it lists: those of the rows in view
 * around this play's place in its list (the rows' own count, as the card's list is cut). Rows
 * the user added have none.
 */
export function topPlayCoverUrls(shown: ShownTopPlays): string[] {
  const rows = shown.rows.slice(0, STYLE_PACK_LIMITS.sceneTopPlays - 1);
  const first = topPlayWindow(shown.index, rows.length + (shown.index === null ? 0 : 1));
  const urls = new Set<string>();
  rows.forEach((row, at) => {
    const place = topPlayRank(at, shown.index);
    if (row.coverUrl !== null && place >= first && place < first + TOP_PLAYS_PICTURE_ROWS) {
      urls.add(row.coverUrl);
    }
  });
  return [...urls];
}
