/**
 * What a clip shows of the player: the values the replay and the osu! website give, with the
 * values the clip's own overrides replace (`PlayerOverrides`). The one rule for every place that
 * draws the player (the cards, the elements, the thumbnail) and for what the independence checks
 * compare: a field the clip overrides is its value, a field it does not follows the data, and a
 * profile value the data has not got and the clip did not give is no value.
 */

import type { OsuUser } from '../api-osu.ts';
import type { AssetRef } from '../asset-refs.ts';
import type { SceneData } from './scene-data.ts';
import { noTopPlays } from './top-plays.ts';
import type { TopPlays } from './top-plays.ts';
import type { PictureFrame } from '../styles/picture-frame.ts';
import { shownBadges, shownMonthly } from '../styles/player-lists.ts';
import type { MonthCount, ShownBadge } from '../styles/player-lists.ts';
import type { BeatmapOverrides } from '../styles/beatmap-overrides.ts';
import type { PlayerField, PlayerOverrides } from '../styles/player-overrides.ts';

/** What the data says of the player: the replay's name and the website's profile. */
export interface PlayerSource {
  /** The name the replay gives ("Auto" for Auto). */
  readonly name: string;
  /** The website's profile; null without the API, for Auto, or when not found. */
  readonly online: Readonly<OsuUser> | null;
}

/**
 * A picture the player is shown with: the data's (`data`: the website's, or the initial when it
 * has none), one of the user's (`own`, in its frame), or none (`null`: the initial).
 */
export type PlayerPicture =
  | { readonly source: 'data' }
  | { readonly source: 'own'; readonly asset: AssetRef; readonly frame: PictureFrame }
  | null;

/** The values of a player as a clip shows them. */
export interface PlayerValues {
  readonly name: string;
  /** The country code; null: none. */
  readonly country: string | null;
  readonly countryName: string | null;
  readonly globalRank: number | null;
  readonly countryRank: number | null;
  readonly pp: number | null;
  /** 0–1. */
  readonly accuracy: number | null;
  readonly level: number | null;
  readonly playCount: number | null;
  readonly playTimeSeconds: number | null;
  readonly avatar: PlayerPicture;
  readonly cover: PlayerPicture;
  /** The badges shown (the website's but those left off, then the user's own); how many the player has in all; null: not known. */
  readonly badges: { readonly list: readonly ShownBadge[]; readonly total: number } | null;
  /** The plays per month shown, oldest first. */
  readonly monthly: readonly MonthCount[];
  /** The pp gain typed for the card; null: it is worked out. */
  readonly ppGain: number | null;
}

/** Seconds in an hour (the play time is typed in hours). */
const HOUR = 3600;

let regionNames: Intl.DisplayNames | null | undefined;

/**
 * The name of the country `code` in English (`Finland`); the code itself when the platform does
 * not know it.
 */
export function countryNameOf(code: string): string {
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
    } catch {
      regionNames = null;
    }
  }
  try {
    return regionNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** Whether `player` has a value of its own for `field`. */
function typed(player: Readonly<PlayerOverrides> | undefined, field: PlayerField): boolean {
  return player !== undefined && Object.hasOwn(player, field);
}

/** `field` of `player` when it has one of its own, else `data`. */
function ownOr<F extends PlayerField, T>(
  player: Readonly<PlayerOverrides> | undefined,
  field: F,
  data: T,
): T | Exclude<PlayerOverrides[F], undefined> {
  return typed(player, field) ? (player![field] as Exclude<PlayerOverrides[F], undefined>) : data;
}

/** The picture `field` of `player` stands for. */
function pictureOf(
  player: Readonly<PlayerOverrides> | undefined,
  field: 'avatar' | 'cover',
): PlayerPicture {
  const own = player?.[field];
  if (own === undefined) return { source: 'data' };
  return own.asset === null ? null : { source: 'own', asset: own.asset, frame: own.frame };
}

/** The values `player` makes of `source`. */
export function playerValues(
  player: Readonly<PlayerOverrides> | undefined,
  source: Readonly<PlayerSource>,
): PlayerValues {
  const user = source.online;
  const country = ownOr(player, 'country', user?.countryCode ?? null);
  const playTime = player?.playTime;
  const ownBadges = player?.ownBadgesOnly === true;
  const badgeSource = ownBadges ? null : user;
  const monthlySource = player?.ownMonthlyOnly === true ? null : user;
  return {
    name: player?.name ?? source.name,
    country,
    countryName:
      country === null
        ? null
        : country === user?.countryCode && user.countryName !== null
          ? user.countryName
          : countryNameOf(country),
    globalRank: ownOr(player, 'globalRank', user?.globalRank ?? null),
    countryRank: ownOr(player, 'countryRank', user?.countryRank ?? null),
    pp: player?.pp ?? user?.pp ?? null,
    accuracy: player?.accuracy ?? user?.accuracy ?? null,
    level: player?.level ?? user?.level ?? null,
    playCount: player?.playCount ?? user?.playCount ?? null,
    playTimeSeconds: playTime === undefined ? (user?.playTimeSeconds ?? null) : playTime * HOUR,
    avatar: pictureOf(player, 'avatar'),
    cover: pictureOf(player, 'cover'),
    badges:
      user === null && player?.badges === undefined && !ownBadges
        ? null
        : shownBadges(player?.badges, badgeSource?.badgeList ?? [], badgeSource?.badges ?? 0),
    monthly: shownMonthly(player?.monthly, monthlySource?.monthlyPlayCounts ?? []),
    ppGain: player?.ppGain ?? null,
  };
}

/**
 * Whether the overrides `player` (and the card's own best scores `topPlays`) hold a value that
 * only a website's profile gives: a rank, the profile's pp, accuracy, level, play count or play
 * time, a country, a cover picture, an added badge, a month of plays or a best score of the
 * card's own. What the clip types is data like the website's and wins over it, so a card that
 * has one draws the profile layout whether or not the website gave the player. A typed name or
 * avatar does not count (the title bar draws those), nor does a value that says there is none (no
 * rank, no country, no cover picture), a badge left off or a place and a pp gain (they belong to
 * the play, not the profile).
 */
export function typedWebsiteValues(
  player: Readonly<PlayerOverrides> | undefined,
  topPlays?: Readonly<TopPlays>,
): boolean {
  if (topPlays !== undefined && !noTopPlays(topPlays)) return true;
  if (player === undefined) return false;
  const numbers = [
    'globalRank',
    'countryRank',
    'pp',
    'accuracy',
    'level',
    'playCount',
    'playTime',
  ] as const;
  if (numbers.some((field) => typeof player[field] === 'number')) return true;
  if (typeof player.country === 'string') return true;
  if (player.cover !== undefined && player.cover.asset !== null) return true;
  const { added = [], unlisted = 0 } = player.badges ?? {};
  if (added.length > 0 || unlisted > 0) return true;
  return player.monthly !== undefined && Object.keys(player.monthly).length > 0;
}

/** What a card changed of what the data says: its own player values, beatmap values and best scores. */
export interface CardChanges {
  readonly player?: Readonly<PlayerOverrides> | undefined;
  /** Those of the second play, on a card of two. */
  readonly secondPlayer?: Readonly<PlayerOverrides> | undefined;
  readonly beatmap?: Readonly<BeatmapOverrides> | undefined;
  readonly topPlays?: Readonly<TopPlays> | undefined;
}

export const cardChangesOf = (card: CardChanges): CardChanges => {
  const { player, secondPlayer, beatmap, topPlays } = card;
  return { player, secondPlayer, beatmap, topPlays };
};

/**
 * `data` as a card with `own` shows it: the card's own values for the player and the beatmap and its
 * own best scores. The data itself is shared between cards and is not changed.
 */
export function sceneDataForCard(data: SceneData, own: Readonly<CardChanges>): SceneData {
  const { player, beatmap, topPlays } = own;
  if (player === undefined && beatmap === undefined && topPlays === undefined) return data;
  return {
    ...data,
    player: player === undefined ? data.player : { ...data.player, overrides: player },
    beatmap: beatmap === undefined ? data.beatmap : { ...data.beatmap, overrides: beatmap },
    ...(topPlays === undefined ? {} : { topPlays: topPlays as TopPlays }),
  };
}

/** `data` of the second play as a card of two with `own` shows it (see `sceneDataForCard`). */
export const sceneDataForSecond = (data: SceneData, own: Readonly<CardChanges>): SceneData =>
  sceneDataForCard(data, { player: own.secondPlayer, beatmap: own.beatmap });

/**
 * The place the card writes: the one typed for the card (whatever the data has, and with or
 * without the website's data: it is the user's value), else the place on the card's own board.
 * `filter` names the mods the place is among; a typed place has none.
 */
export function shownPlace(data: SceneData): { rank: number | null; filter: string | null } {
  const own = data.player.overrides;
  if (typed(own, 'place')) return { rank: own!.place ?? null, filter: null };
  return {
    rank: data.online?.leaderboardRank ?? null,
    filter: data.online?.leaderboardFilter ?? null,
  };
}
