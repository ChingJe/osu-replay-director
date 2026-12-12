/**
 * Which typed values make a clip draw the profile layout of the player card, and what a card
 * shows of its own typed values when the website gave no player.
 */
import { describe, expect, it } from 'vitest';
import { shownTopPlays } from '../src/scenes/top-plays-shown.ts';
import { sceneDataForCard, typedWebsiteValues } from '../src/scenes/player-values.ts';
import type { PlayerOverrides } from '../src/styles/player-overrides.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import { AUTO_ON_WEBSITE, ONLINE, UNKNOWN_PLAYER } from './card-fixtures.ts';

const PICTURE = {
  asset: { sha256: 'a'.repeat(64), name: 'x.png', mediaType: 'image/png' },
  frame: { x: 0, y: 0, scale: 1 },
} as unknown as NonNullable<PlayerOverrides['cover']>;

/** Typed values that only a website's profile gives, one field each. */
const WEBSITE_ONLY: readonly (readonly [string, PlayerOverrides])[] = [
  ['globalRank', { globalRank: 120 }],
  ['countryRank', { countryRank: 4 }],
  ['pp', { pp: 9000 }],
  ['accuracy', { accuracy: 0.98 }],
  ['level', { level: 100 }],
  ['playCount', { playCount: 5000 }],
  ['playTime', { playTime: 300 }],
  ['country', { country: 'FI' }],
  ['cover', { cover: PICTURE }],
  [
    'badges added',
    { badges: { removed: [], added: [{ id: 'b', label: 'x', picture: PICTURE.asset }] } },
  ],
  ['monthly', { monthly: { '2026-01': 3 } }],
] as unknown as readonly (readonly [string, PlayerOverrides])[];

/** Typed values that do not count: the title bar draws them, or they say there is none. */
const NOT_WEBSITE_ONLY: readonly (readonly [string, PlayerOverrides])[] = [
  ['name', { name: 'Someone' }],
  ['avatar', { avatar: PICTURE }],
  ['no global rank', { globalRank: null }],
  ['no country rank', { countryRank: null }],
  ['no country', { country: null }],
  ['no cover picture', { cover: { ...PICTURE, asset: null } }],
  ['badges left off', { badges: { removed: ['https://x/a.png'], added: [] } }],
  ['no month', { monthly: {} }],
  ['place', { place: 3 }],
  ['pp gain', { ppGain: 12 }],
];

describe('typedWebsiteValues', () => {
  it('is false without typed values', () => {
    expect(typedWebsiteValues(undefined)).toBe(false);
    expect(typedWebsiteValues({})).toBe(false);
    expect(typedWebsiteValues(undefined, { edits: {}, added: [] })).toBe(false);
  });

  it.each(WEBSITE_ONLY)('is true for a typed %s', (_name, player) => {
    expect(typedWebsiteValues(player)).toBe(true);
  });

  it.each(NOT_WEBSITE_ONLY)('is false for %s', (_name, player) => {
    expect(typedWebsiteValues(player)).toBe(false);
  });

  it('is true for a best score of the clip’s own', () => {
    const own = { edits: {}, added: [{ id: 'n', title: 'T', mods: '', accuracy: 0.9, pp: 100 }] };
    expect(typedWebsiteValues(undefined, own)).toBe(true);
    expect(typedWebsiteValues(undefined, { edits: { 's:1': { pp: 3 } }, added: [] })).toBe(true);
  });
});

describe('scene.online of a clip', () => {
  const online = (data: typeof UNKNOWN_PLAYER, player?: PlayerOverrides): unknown =>
    sceneValues(player === undefined ? data : sceneDataForCard(data, { player })).get(
      'scene.online',
    );

  it('is true with a typed website value, for Auto and an unknown player, and false otherwise', () => {
    for (const data of [UNKNOWN_PLAYER, AUTO_ON_WEBSITE]) {
      expect(online(data)).toBe(false);
      for (const [name, player] of WEBSITE_ONLY) expect(online(data, player), name).toBe(true);
      for (const [name, player] of NOT_WEBSITE_ONLY) expect(online(data, player), name).toBe(false);
    }
    expect(online(ONLINE)).toBe(true);
  });

  it('is independent per clip: one clip’s typed value changes no other', () => {
    const typed = sceneDataForCard(UNKNOWN_PLAYER, { player: { globalRank: 5 } });
    expect(sceneValues(typed).get('scene.online')).toBe(true);
    expect(sceneValues(UNKNOWN_PLAYER).get('scene.online')).toBe(false);
  });
});

describe('the best scores of a play without a website player', () => {
  const own = { edits: {}, added: [{ id: 'n', title: 'Mine', mods: '', accuracy: 0.9, pp: 100 }] };

  it('are the clip’s own, with nothing from the website’s scores', () => {
    const shown = shownTopPlays(sceneDataForCard(UNKNOWN_PLAYER, { topPlays: own }));
    expect(shown.rows.map((row) => row.title)).toEqual(['Mine']);
    expect(shown.index).toBeNull();
    expect(shown.gain).toBeNull();
    const none = shownTopPlays(UNKNOWN_PLAYER);
    expect(none.rows).toEqual([]);
  });
});
