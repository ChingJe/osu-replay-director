/**
 * What the elements, the leaderboard rows and the thumbnail read of the player when a clip has
 * values of its own: each field is the clip's, the rest follow the data, and a clip with none reads
 * exactly the data (what a project saved before the values existed draws).
 */
import { describe, expect, it } from 'vitest';
import type { HitWindows, LeaderboardRow, PlayerOverrides, Value, WidgetSources } from '@ord/core';
import type { HudState } from '../src/render/types.ts';
import { leaderboardRowItems } from '../src/render/pack/leaderboard-items.ts';
import { readPackValues } from '../src/render/pack/pack-values.ts';
import { liveTextValues } from '../src/render/hud/live-text.ts';
import { shownAvatar } from '../src/thumbnail/shown-avatar.ts';

const WINDOWS: HitWindows = { hit300: 40, hit100: 80, hit50: 120, missAfter: 130 };
const FILE = { sha256: 'a'.repeat(64), type: 'png' as const, name: 'me.png' };
const OWN = { asset: FILE, frame: { x: 0.2, y: 0, scale: 1.5 } };

const USER = {
  userId: 77,
  username: 'Website Name',
  countryCode: 'FI',
  countryName: 'Finland',
  avatarUrl: null,
  globalRank: 1834,
  countryRank: 41,
  pp: 7412,
  accuracy: 0.9871,
  level: 101.4,
  playCount: 48_211,
  playTimeSeconds: 1320 * 3600,
  coverUrl: null,
} as unknown as NonNullable<WidgetSources['player']>;

const SOURCES = {
  clockRate: 1,
  playerName: 'Replay Name',
  player: USER,
  playText: {},
  avatars: [{ userId: 77, sha256: 'c'.repeat(64) }],
} as unknown as WidgetSources;

const STATE = {
  score: 1,
  combo: 1,
  maxCombo: 1,
  accuracy: 1,
  client: 'lazer',
  health: 1,
  judgements: { count300: 1, count100: 0, count50: 0, countMiss: 0 },
  widgetSources: SOURCES,
} as unknown as HudState;

const NAMES = [
  'player.name',
  'player.country',
  'player.globalRank',
  'player.countryRank',
  'player.pp',
  'player.accuracy',
  'player.playCount',
  'player.level',
];

function read(player?: PlayerOverrides, names: string[] = NAMES): Map<string, Value> {
  const into = new Map<string, Value>();
  readPackValues(into, names, STATE, WINDOWS, 0, null, null, false, undefined, player);
  return into;
}

describe('the values an element reads of the player', () => {
  it('are the data’s for a clip with no values of its own', () => {
    const shown = read();
    expect(Object.fromEntries(shown)).toEqual({
      'player.name': 'Replay Name',
      'player.country': 'FI',
      'player.globalRank': 1834,
      'player.countryRank': 41,
      'player.pp': 7412,
      'player.accuracy': 0.9871,
      'player.playCount': 48_211,
      'player.level': 101.4,
    });
  });

  it('are the clip’s for each field it has and the data’s for the rest', () => {
    const shown = read({ name: 'Typed', pp: 9000, globalRank: null, country: 'JP' });
    expect(shown.get('player.name')).toBe('Typed');
    expect(shown.get('player.pp')).toBe(9000);
    expect(shown.get('player.globalRank')).toBeNull();
    expect(shown.get('player.country')).toBe('JP');
    expect(shown.get('player.countryRank')).toBe(41);
    expect(shown.get('player.accuracy')).toBe(0.9871);
  });

  it('give the avatar as the user’s own picture in its frame, none, or the website’s', () => {
    const avatar = (player?: PlayerOverrides) =>
      read(player, ['player.avatar']).get('player.avatar');
    expect(avatar({ avatar: OWN })).toEqual({
      kind: 'image',
      source: 'library',
      id: FILE.sha256,
      frame: OWN.frame,
    });
    expect(avatar({ avatar: { asset: null, frame: OWN.frame } })).toBeNull();
    // The website's, as before the values existed.
    expect(avatar()).toEqual({ kind: 'image', source: 'avatar', id: 'c'.repeat(64) });
  });

  it('give the place typed for the leaderboard element, or none', () => {
    expect(read({ place: 5 }, ['leaderboard.liveRank']).get('leaderboard.liveRank')).toBe(5);
    expect(read({ place: null }, ['leaderboard.liveRank']).get('leaderboard.liveRank')).toBeNull();
    expect(read(undefined, ['leaderboard.liveRank']).get('leaderboard.liveRank')).toBeNull();
  });
});

describe('the text tokens of a text element', () => {
  it('write the player’s name and place typed for the clip, with no website data', () => {
    expect(liveTextValues(STATE, undefined, { name: 'Typed', place: 12 })).toMatchObject({
      player: 'Typed',
      rank: '12',
    });
    // A place typed as none writes nothing, too.
    expect(liveTextValues(STATE, undefined, { place: null })).not.toHaveProperty('rank');
  });

  it('are the data’s for a clip with no values of its own', () => {
    const values = liveTextValues(STATE);
    expect(values).not.toHaveProperty('rank');
    expect(values.player).toBeUndefined();
  });
});

describe('the rows of a leaderboard', () => {
  const row = (live: boolean, name: string): LeaderboardRow => ({
    rank: 1,
    username: name,
    userId: 5,
    pp: 1,
    score: 1,
    total: null,
    accuracy: 1,
    maxCombo: 1,
    misses: 0,
    mods: [],
    grade: 'S',
    live,
  });

  it('show the leaderboard clip’s own name and picture on the play’s row only', () => {
    const [own, other] = leaderboardRowItems(
      [row(true, 'Replay Name'), row(false, 'Somebody')],
      null,
      'lazer',
      { name: 'Typed', avatar: OWN },
    );
    expect(own).toMatchObject({
      name: 'Typed',
      avatar: { kind: 'image', source: 'library', id: FILE.sha256 },
    });
    expect(other).toMatchObject({ name: 'Somebody' });
    // Another player's row keeps the website's picture of that player (none was prepared here).
    expect(other!.avatar).toBeNull();
  });

  it('are the data’s with no values of the clip’s own', () => {
    const [own] = leaderboardRowItems([row(true, 'Replay Name')], null, 'lazer');
    expect(own).toMatchObject({ name: 'Replay Name' });
  });
});

describe('the avatar a thumbnail shows', () => {
  const pictures = { avatar: { tag: 'website' }, assets: new Map([[FILE.sha256, { tag: 'own' }]]) };
  const shown = (player?: PlayerOverrides) =>
    shownAvatar(player === undefined ? {} : { player }, pictures as never);

  it('is the website’s with no choice, with no framing', () => {
    expect(shown()).toEqual({ picture: pictures.avatar, frame: null, sha256: null });
  });

  it('is the chosen picture in its framing', () => {
    expect(shown({ avatar: OWN })).toEqual({
      picture: { tag: 'own' },
      frame: OWN.frame,
      sha256: FILE.sha256,
    });
  });

  it('is none (the initials) when switched off, or while the chosen file is not loaded', () => {
    expect(shown({ avatar: { asset: null, frame: OWN.frame } }).picture).toBeNull();
    const other = { asset: { ...FILE, sha256: 'b'.repeat(64) }, frame: OWN.frame };
    expect(shown({ avatar: other }).picture).toBeNull();
  });
});
