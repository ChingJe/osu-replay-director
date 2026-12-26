/**
 * Which player values a style reads, found by the names it reads (`player.name`,
 * `player.avatar`…), so that a style of a pack is covered without a list of styles.
 */

import { PLAYER_FIELDS } from './player-overrides.ts';
import type { PlayerField } from './player-overrides.ts';

/**
 * The field each name of a play's or a card's values stands for, by the name before any suffix:
 * `player.name` and its text `player.name.text` are the name. A name that is not here is not a
 * player value that can be overridden.
 */
const NAME_FIELDS: Readonly<Record<string, PlayerField>> = Object.freeze({
  'player.name': 'name',
  'player.avatar': 'avatar',
  'player.country': 'country',
  'player.countryName': 'country',
  'player.flag': 'country',
  'player.flag.ratio': 'country',
  'player.globalRank': 'globalRank',
  'player.countryRank': 'countryRank',
  'player.pp': 'pp',
  'player.accuracy': 'accuracy',
  'player.level': 'level',
  'player.playCount': 'playCount',
  'player.playTime': 'playTime',
  'player.cover': 'cover',
  'player.badges': 'badges',
  'player.badgeImages': 'badges',
  'player.monthlyPlays': 'monthly',
  'player.monthlyPlays.ticks': 'monthly',
  'player.monthlyPlays.years': 'monthly',
  'player.monthlyPlays.span': 'monthly',
  'online.totalPp': 'ppGain',
  'online.leaderboardRank': 'place',
  'leaderboard.liveRank': 'place',
});

/** The fields the names `names` read (each a name of the values of a play or a card), in the inspector's order. */
export function playerFieldsOfNames(names: Iterable<string>): PlayerField[] {
  const found = new Set<PlayerField>();
  for (const name of names) {
    // `player.name.text` is the text of `player.name`.
    const field = NAME_FIELDS[name] ?? NAME_FIELDS[name.replace(/\.text$/, '')];
    if (field !== undefined) found.add(field);
  }
  return PLAYER_FIELDS.filter((field) => found.has(field));
}

/** The names a text with tokens (`{player}`, `{player.pp}`) reads, as the names of the values. */
export function playerNamesInText(template: string): string[] {
  const names: string[] = [];
  for (const [, token] of template.matchAll(/\{([A-Za-z.]+)\}/g)) {
    // The short tokens of the player's name and of the play's place on the board.
    names.push(
      token === 'player' ? 'player.name' : token === 'rank' ? 'online.leaderboardRank' : token!,
    );
  }
  return names;
}
