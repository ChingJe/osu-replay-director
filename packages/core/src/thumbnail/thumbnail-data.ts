/**
 * The data a thumbnail shows: the token values of a play (from the project's own play, a
 * replay of the library or a beatmap only), with the values the user typed for some tokens in
 * place of the source's, and the play's status (#1 on the beatmap, a new top play, FC or the
 * misses), which the `{status}` token and the status badges show.
 */

import type { DifficultyInfo, ReplayInfo } from '../api-library.ts';
import type { BeatmapMetadata } from '../beatmap/types.ts';
import { modsToken, playFileNameValues, zonedDateToken } from '../export/play-file-name.ts';
import { formatAccuracy, gradeLetter } from '../grades.ts';
import type { SceneData } from '../scenes/scene-data.ts';
import type { TextToken, TextValues } from '../text-template.ts';
import type { BadgeSource, ThumbnailDesign } from './design.ts';

/** What the status of a play is made of; null where the data does not tell. */
export interface StatusFacts {
  /** Its place on the beatmap's leaderboard. */
  rank: number | null;
  /** Whether it would be among the player's best scores. */
  topPlay: boolean | null;
  misses: number | null;
}

/** A play's data as a source gives it, before the user's own values. */
export interface ThumbnailFacts {
  values: TextValues;
  status: StatusFacts;
}

/** What a thumbnail is drawn with: the token values and the status, with the user's values. */
export interface ThumbnailData {
  values: TextValues;
  /** The mods' acronyms, without Classic; empty without mods. */
  mods: string[];
  /** The facts of the status, most notable first (see {@link statusTokens}). */
  status: string[];
  /** The badges' "FC or misses": empty when the misses are not known. */
  misses: string;
}

/** `n MISS` or `n MISSES`. */
function missText(misses: number): string {
  return `${misses} ${misses === 1 ? 'MISS' : 'MISSES'}`;
}

/**
 * The facts of a play's status, most notable first: `#1` when it is first on the beatmap's
 * leaderboard, `NEW TOP PLAY` when it is among the player's best scores, then `FC` or the
 * misses (`2 MISSES`); without what the data does not tell.
 */
export function statusTokens(facts: Readonly<StatusFacts>): string[] {
  const tokens: string[] = [];
  if (facts.rank === 1) tokens.push('#1');
  if (facts.topPlay === true) tokens.push('NEW TOP PLAY');
  if (facts.misses !== null) tokens.push(facts.misses === 0 ? 'FC' : missText(facts.misses));
  return tokens;
}

/** The `{status}` of a play: the last, least notable of its facts (FC or its misses, mostly). */
export function statusToken(facts: Readonly<StatusFacts>): string {
  return statusTokens(facts).at(-1) ?? '';
}

/** The kinds of status a badge is coloured by. */
export type StatusKind = 'first' | 'topPlay' | 'fc' | 'miss';

/** The kind of status `text` says, as a badge coloured by its status reads it; null for none. */
export function statusKind(text: string): StatusKind | null {
  if (text === '#1') return 'first';
  if (text === 'NEW TOP PLAY') return 'topPlay';
  if (text === 'FC') return 'fc';
  return /\bMISS(ES)?\b/.test(text) ? 'miss' : null;
}

/** What a badge of `source` says (a custom badge's text is filled in by the caller). */
export function badgeText(
  source: BadgeSource,
  data: Readonly<ThumbnailData>,
  text: string,
): string {
  switch (source) {
    case 'auto':
      return data.status[0] ?? '';
    case 'miss':
      return data.misses;
    case 'first':
      return '#1';
    case 'topPlay':
      return 'NEW TOP PLAY';
    case 'custom':
      return text;
  }
}

/** A whole number written in `value` (`#12`, `3 misses`), or null when there is none. */
function wholeNumber(value: string): number | null {
  const match = /\d+/.exec(value);
  return match === null ? null : Number(match[0]);
}

/** Mod acronyms written in `value` (`HDDT`, `HD DT`, `+HD,DT`); none for `NM`. */
export function modsOf(value: string): string[] {
  const acronyms: string[] = [];
  for (const word of value.toUpperCase().split(/[^A-Z0-9]+/)) {
    for (let index = 0; index + 2 <= word.length; index += 2)
      acronyms.push(word.slice(index, index + 2));
  }
  return acronyms.filter((acronym) => acronym !== 'NM');
}

/**
 * The data `facts` give with the fields of `design` the user typed in place of the source's:
 * the status follows a typed rank or miss count, and a typed `{status}` is what an automatic
 * badge says.
 */
export function thumbnailData(
  facts: Readonly<ThumbnailFacts>,
  fields: ThumbnailDesign['fields'],
): ThumbnailData {
  const values: Partial<Record<TextToken, string>> = { ...facts.values };
  const manual = new Set<TextToken>();
  for (const [token, source] of Object.entries(fields) as [
    TextToken,
    (typeof fields)[TextToken],
  ][]) {
    if (source?.kind !== 'manual') continue;
    values[token] = source.value;
    manual.add(token);
  }
  const status: StatusFacts = {
    rank: manual.has('rank') ? wholeNumber(values.rank ?? '') : facts.status.rank,
    topPlay: facts.status.topPlay,
    misses: manual.has('misses') ? wholeNumber(values.misses ?? '') : facts.status.misses,
  };
  const tokens = statusTokens(status);
  if (!manual.has('status')) values.status = tokens.at(-1) ?? '';
  return {
    values,
    mods: modsOf(values.mods ?? ''),
    status: manual.has('status') ? [values.status ?? ''] : tokens,
    misses: status.misses === null ? '' : status.misses === 0 ? 'FC' : missText(status.misses),
  };
}

/** A difficulty's and its set's ids on the osu! website, as its `.osu` file gives them. */
export type BeatmapIds = Pick<BeatmapMetadata, 'beatmapId' | 'beatmapSetId'>;

/**
 * The `{beatmap_url}` of a difficulty: its page on the osu! website when its set's id is known
 * (the difficulty's own place on it with its id too); empty when not.
 */
export function beatmapPageUrl(ids: Readonly<BeatmapIds> | null | undefined): string {
  const set = ids?.beatmapSetId ?? null;
  if (set === null) return '';
  const id = ids?.beatmapId ?? null;
  return id === null
    ? `https://osu.ppy.sh/beatmapsets/${set}`
    : `https://osu.ppy.sh/beatmapsets/${set}#osu/${id}`;
}

/** A difficulty's ids as the website gives them. */
export interface OnlineBeatmapIds {
  readonly beatmapsetId: number;
  readonly beatmapId: number;
}

/**
 * The tokens of a play that stay the same as it goes, for the thumbnail and the video alike: its
 * date (`playedAt`, ms since 1970: a replay's own date, not the day it is shown; empty when not
 * known) in the zone `utcOffset` minutes ahead of UTC (an export job's; local time when null or
 * not given), the name of the skin, and the beatmap's page (by the ids its `.osu` gives, else by
 * the website's beatmap).
 */
export function fixedPlayTokens(play: {
  readonly playedAt: number | null;
  readonly utcOffset?: number | null;
  readonly skin: string;
  readonly ids: Readonly<BeatmapIds> | null;
  readonly online: Readonly<OnlineBeatmapIds> | null;
}): Pick<TextValues, 'date' | 'skin' | 'beatmap_url'> {
  const { online } = play;
  return {
    skin: play.skin,
    date: play.playedAt === null ? '' : zonedDateToken(play.playedAt, play.utcOffset ?? null),
    beatmap_url:
      beatmapPageUrl(play.ids) ||
      beatmapPageUrl(
        online === null ? null : { beatmapSetId: online.beatmapsetId, beatmapId: online.beatmapId },
      ),
  };
}

/**
 * The facts of the project's own play, from its scene data; `skin` names the video's skin and
 * `ids` are those the played `.osu` gives (null when it gives none).
 */
export function sceneFacts(
  data: Readonly<SceneData>,
  skin: string,
  now: number,
  ids: Readonly<BeatmapIds> | null,
): ThumbnailFacts {
  const { player, beatmap, play, online } = data;
  const misses = play.counts.countMiss;
  return {
    values: {
      player: player.name,
      artist: beatmap.artist,
      title: beatmap.title,
      diff: beatmap.version,
      mapper: beatmap.creator,
      stars: beatmap.stars === null ? '' : beatmap.stars.toFixed(2),
      mods: modsToken(play.mods),
      acc: formatAccuracy(play.accuracy, play.client),
      pp: play.pp === null ? '' : String(Math.round(play.pp)),
      combo: String(play.maxCombo),
      maxcombo: beatmap.maxCombo === null ? '' : String(beatmap.maxCombo),
      misses: String(misses),
      rank: online?.leaderboardRank == null ? '' : String(online.leaderboardRank),
      grade: gradeLetter(play.grade),
      ...fixedPlayTokens({ playedAt: player.playedAt ?? now, skin, ids, online: beatmap.online }),
    },
    status: {
      rank: online?.leaderboardRank ?? null,
      topPlay: online === null ? null : online.topPlayIndex !== null,
      misses,
    },
  };
}

/** The facts of a beatmap without a play: its own tokens only (`ids` as its `.osu` gives them). */
export function beatmapFacts(
  difficulty: Pick<DifficultyInfo, 'artist' | 'title' | 'version' | 'creator' | 'starRating'>,
  skin: string,
  ids: Readonly<BeatmapIds> | null,
): ThumbnailFacts {
  return {
    values: {
      beatmap_url: beatmapPageUrl(ids),
      artist: difficulty.artist,
      title: difficulty.title,
      diff: difficulty.version,
      mapper: difficulty.creator,
      stars: typeof difficulty.starRating === 'number' ? difficulty.starRating.toFixed(2) : '',
      skin,
    },
    status: { rank: null, topPlay: null, misses: null },
  };
}

/**
 * The facts of a replay of the library as the library lists it (no run of the play: the counts,
 * combo, accuracy and pp of its header; its grade worked out by the caller), on `difficulty`
 * when the library has it. The leaderboard and the best scores are not known.
 */
export function replayFacts(
  replay: Readonly<ReplayInfo>,
  difficulty: Pick<
    DifficultyInfo,
    'artist' | 'title' | 'version' | 'creator' | 'starRating'
  > | null,
  grade: string,
  skin: string,
  ids: Readonly<BeatmapIds> | null,
): ThumbnailFacts {
  const beatmap = difficulty === null ? null : beatmapFacts(difficulty, skin, ids).values;
  const named = playFileNameValues(
    { artist: beatmap?.artist ?? '', title: beatmap?.title ?? '', version: beatmap?.diff ?? '' },
    { replay: replay as ReplayInfo },
  );
  const misses = replay.counts.miss;
  return {
    values: {
      ...beatmap,
      ...named,
      // The replay's own star rating is under its mods.
      stars:
        typeof replay.starRating === 'number'
          ? replay.starRating.toFixed(2)
          : (beatmap?.stars ?? ''),
      combo: String(replay.maxCombo),
      misses: String(misses),
      grade,
      skin,
    },
    status: { rank: null, topPlay: null, misses },
  };
}
