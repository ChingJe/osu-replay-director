/**
 * The data a thumbnail shows: the token values of a play, with the values the user typed for
 * some tokens in place of the play's, and the play's status (#1 on the beatmap, a new top play, FC or the
 * misses), which the `{status}` token and the status badges show.
 */

import type { DifficultyInfo } from '../api-library.ts';
import type { BeatmapMetadata } from '../beatmap/types.ts';
import { modsToken } from '../export/play-file-name.ts';
import { zonedDateToken } from '../text.ts';
import { formatAccuracy, gradeLetter } from '../grades.ts';
import { formatStars } from '../star-colors.ts';
import { THREE_LETTER_MODS } from '../mods.ts';
import type { SceneData } from '../scenes/scene-data.ts';
import type { TextToken, TextValues } from '../text-template.ts';
import type { BadgeSource, ThumbnailDesign } from './design.ts';
import { comboLabel, countOf, defaultCaption, resultOf } from './thumbnail-result.ts';
import type { ThumbnailResult } from './thumbnail-result.ts';

/** What the status of a play is made of; null where the data does not tell. */
export interface StatusFacts {
  /** Its place on the beatmap's leaderboard. */
  rank: number | null;
  /** Whether it would be among the player's best scores. */
  topPlay: boolean | null;
  misses: number | null;
  /** Combo breaks that no missed object caused; null where the data does not tell. */
  sliderBreaks: number | null;
  /** Whether the play failed: it is then never a full combo. */
  failed?: boolean;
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
  /** What the status is made of, with the values typed in (the badges say why they are not drawn from it). */
  facts: StatusFacts;
  /** Whether the status was typed in by hand: it then no longer follows the facts. */
  statusTyped: boolean;
  /** The badges' "FC or misses": empty when the misses are not known. */
  misses: string;
  /** How the play went (FC, its misses or its slider breaks); null when the data does not tell. */
  result: ThumbnailResult | null;
  /** The label of the combo on the middle line (`9288x`, `2.4K / 9.3K`); null without a combo. */
  comboLabel: string | null;
}

/** `n MISS` or `n MISSES`. */
function missText(misses: number): string {
  return `${misses} ${misses === 1 ? 'MISS' : 'MISSES'}`;
}

/** `n SLIDER BREAK` or `n SLIDER BREAKS`. */
function sliderBreakText(breaks: number): string {
  return `${breaks} SLIDER BREAK${breaks === 1 ? '' : 'S'}`;
}

/**
 * How the play went in words: its misses (`2 MISSES`), else its slider breaks (`1 SLIDER BREAK`),
 * else `FC`; null where the data does not tell, and for a failed play that has neither (it is
 * never a full combo).
 */
function outcomeText(facts: Readonly<StatusFacts>): string | null {
  const breaks = facts.sliderBreaks ?? 0;
  if (facts.misses !== null && facts.misses > 0) return missText(facts.misses);
  if (breaks > 0) return sliderBreakText(breaks);
  if (facts.misses === null || facts.failed === true) return null;
  return 'FC';
}

/**
 * The facts of a play's status, most notable first: `#1` when it is first on the beatmap's
 * leaderboard, `NEW TOP PLAY` when it is among the player's best scores, then the outcome:
 * the misses (`2 MISSES`), else the slider breaks (`1 SLIDER BREAK`), else `FC`; `FAILED` for a
 * play that failed; without what the data does not tell.
 */
export function statusTokens(facts: Readonly<StatusFacts>): string[] {
  const tokens: string[] = [];
  if (facts.rank === 1) tokens.push('#1');
  if (facts.topPlay === true) tokens.push('NEW TOP PLAY');
  // A failed play says it failed: that is the outcome, whatever it missed before.
  const outcome = facts.failed === true ? 'FAILED' : outcomeText(facts);
  if (outcome !== null) tokens.push(outcome);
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
  return /\b(MISS(ES)?|SLIDER BREAKS?|FAILED)\b/.test(text) ? 'miss' : null;
}

/**
 * What a badge of `source` says (a custom badge's text is filled in by the caller). A badge that
 * claims a fact (`#1`, `NEW TOP PLAY`) says it only when the data says so; otherwise its text is
 * empty, which a badge is not drawn for.
 */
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
      return data.status.includes('#1') ? '#1' : '';
    case 'topPlay':
      return data.status.includes('NEW TOP PLAY') ? 'NEW TOP PLAY' : '';
    case 'custom':
      return text;
  }
}

/** Whether a badge is drawn, and when it is not, what it would say and why it is not. */
export type BadgeState =
  | { readonly drawn: true; readonly text: string }
  | {
      readonly drawn: false;
      /** The text the badge would have, to size the place it keeps in the editor. */
      readonly wouldSay: string;
      /** One sentence saying which fact of the data takes the badge away. */
      readonly reason: string;
    };

/** What a badge says when the data gives it something to say, to size the place of one that does not. */
const WOULD_SAY: Record<Exclude<BadgeSource, 'custom'>, string> = {
  auto: 'STATUS',
  miss: 'FC',
  first: '#1',
  topPlay: 'NEW TOP PLAY',
};

/** Why a badge of `source` has nothing to say (the facts it reads are not what it claims). */
function undrawnReason(source: BadgeSource, data: Readonly<ThumbnailData>): string {
  const { rank, topPlay, failed, misses } = data.facts;
  // A status typed in by hand is all that the status badges go by, whatever the play is.
  if (data.statusTyped && (source === 'first' || source === 'topPlay' || source === 'auto')) {
    return 'Not drawn: the status was typed in by hand.';
  }
  switch (source) {
    case 'first':
      if (rank === null) return 'Not drawn: this play’s place on the leaderboard is not known.';
      if (rank < 1) return 'Not drawn: this play is not on the leaderboard.';
      return `Not drawn: this play is #${rank} on the leaderboard.`;
    case 'topPlay':
      if (topPlay === null) return 'Not drawn: whether this play is a new top play is not known.';
      return 'Not drawn: this play is not a new top play.';
    case 'miss':
      if (failed === true && misses !== null)
        return 'Not drawn: a failed play with no miss is not an FC.';
      return 'Not drawn: the number of misses is not known.';
    case 'auto':
      return 'Not drawn: the data tells no status for this play.';
    case 'custom':
      return 'Not drawn: the badge has no text.';
  }
}

/**
 * Whether a badge is drawn and why not: the one place that decides it, for the picture and for
 * the editor's hint alike. A badge is drawn when its text, as `fill` writes it (its tokens filled
 * in), is not blank; `written` is a custom badge's text as typed.
 */
export function badgeState(
  source: BadgeSource,
  data: Readonly<ThumbnailData>,
  written: string,
  fill: (template: string) => string = (template) => template,
): BadgeState {
  const text = fill(badgeText(source, data, written));
  if (text.trim() !== '') return { drawn: true, text };
  return {
    drawn: false,
    wouldSay: source === 'custom' ? written.trim() || 'TEXT' : WOULD_SAY[source],
    reason: undrawnReason(source, data),
  };
}

/**
 * Mod acronyms written in `value` (`HDDT`, `HD DT`, `+HD,DT`); none for `NM`. The rate of a
 * speed mod written after it (`HDDT(1.3x)`) stays with that mod (`DT(1.3x)`).
 */
export function modsOf(value: string): string[] {
  const mods: string[] = [];
  for (const [, word, rate] of value
    .toUpperCase()
    .matchAll(/([A-Z0-9]+)(?:\((\d+(?:\.\d+)?)X\))?/g)) {
    // Two letters each, except the acronyms known to have three (`SV2`).
    for (let index = 0; index + 2 <= word!.length;) {
      const size = THREE_LETTER_MODS.includes(word!.slice(index, index + 3)) ? 3 : 2;
      const last = index + size + 2 > word!.length;
      mods.push(
        word!.slice(index, index + size) + (last && rate !== undefined ? `(${rate}x)` : ''),
      );
      index += size;
    }
  }
  return mods.filter((mod) => mod !== 'NM');
}

/**
 * The data `facts` give with the fields of `design` the user typed in place of the source's:
 * the status follows a typed rank or miss count, and a typed `{status}` is what an automatic
 * badge says.
 */
export function thumbnailData(
  facts: Readonly<ThumbnailFacts>,
  fields: ThumbnailDesign['fields'],
  player?: ThumbnailDesign['player'],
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
  // A country typed for the thumbnail (none: no country) is the `{country}`, whatever was typed as a field.
  if (player !== undefined && Object.hasOwn(player, 'country'))
    values.country = player.country ?? '';
  const status: StatusFacts = {
    rank: manual.has('rank') ? countOf(values.rank ?? '') : facts.status.rank,
    topPlay: facts.status.topPlay,
    // A typed count that cannot be read is not taken: the source's stays.
    misses: (manual.has('misses') ? countOf(values.misses ?? '') : null) ?? facts.status.misses,
    sliderBreaks:
      (manual.has('sliderbreaks') ? countOf(values.sliderbreaks ?? '') : null) ??
      facts.status.sliderBreaks,
    ...(facts.status.failed === undefined ? {} : { failed: facts.status.failed }),
  };
  const tokens = statusTokens(status);
  if (!manual.has('status')) values.status = tokens.at(-1) ?? '';
  const mods = modsOf(values.mods ?? '');
  const result = resultOf(status.misses, status.sliderBreaks, status.failed === true);
  if (!manual.has('caption')) values.caption = defaultCaption(status.rank, mods, result);
  return {
    values,
    mods,
    status: manual.has('status') ? [values.status ?? ''] : tokens,
    facts: status,
    statusTyped: manual.has('status'),
    misses: outcomeText(status) ?? '',
    result,
    comboLabel: comboLabel(result, values.combo, values.maxcombo),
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
  // Auto's play is a full combo whatever the engine counted.
  const misses = play.auto ? 0 : play.counts.countMiss;
  // A place among the scores of some mods only is not a place on the beatmap, which `{rank}`, the
  // `#1` badge and the caption would say: a filtered board gives none (it can be typed in).
  const place = online?.leaderboardFilter == null ? (online?.leaderboardRank ?? null) : null;
  return {
    values: {
      player: player.name,
      artist: beatmap.artist,
      title: beatmap.title,
      diff: beatmap.version,
      mapper: beatmap.creator,
      stars: beatmap.stars === null ? '' : formatStars(beatmap.stars),
      mods: modsToken(play.mods),
      acc: formatAccuracy(play.accuracy, play.client),
      pp: play.pp === null ? '' : String(Math.round(play.pp)),
      combo: String(play.maxCombo),
      maxcombo: beatmap.maxCombo === null ? '' : String(beatmap.maxCombo),
      misses: String(misses),
      sliderbreaks: String(play.auto ? 0 : play.sliderBreaks),
      fcpp: play.fcPp === null ? '' : String(Math.round(play.fcPp)),
      bpm: String(Math.round(beatmap.bpm.main)),
      country: player.online?.countryCode ?? '',
      rank: place === null ? '' : String(place),
      grade: gradeLetter(play.grade),
      ...fixedPlayTokens({ playedAt: player.playedAt ?? now, skin, ids, online: beatmap.online }),
    },
    status: {
      rank: place,
      topPlay: online === null ? null : online.topPlayIndex !== null && online.topPlayIsNew,
      misses,
      sliderBreaks: play.auto ? 0 : play.sliderBreaks,
      failed: play.failed !== null,
    },
  };
}

/** The facts of a beatmap without a play: its own tokens only (`ids` as its `.osu` gives them). */
export function beatmapFacts(
  difficulty: Pick<DifficultyInfo, 'artist' | 'title' | 'version' | 'creator' | 'starRating'> &
    Partial<Pick<DifficultyInfo, 'bpm'>>,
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
      stars: typeof difficulty.starRating === 'number' ? formatStars(difficulty.starRating) : '',
      skin,
      // The main BPM with no mods: there is no play to put a rate on it.
      bpm: typeof difficulty.bpm === 'number' ? String(Math.round(difficulty.bpm)) : '',
    },
    status: { rank: null, topPlay: null, misses: null, sliderBreaks: null },
  };
}
