/** Filling a player's values in from a player looked up before: what each field becomes, and what fits in a project. */
import { describe, expect, it } from 'vitest';
import type { OsuUser } from '../src/api-osu.ts';
import { MAX_ASSETS } from '../src/asset-refs.ts';
import { newThumbnailDesign } from '../src/edit/thumbnail-edit.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { thumbnailData } from '../src/thumbnail/thumbnail-data.ts';
import type { ThumbnailFacts } from '../src/thumbnail/thumbnail-data.ts';
import { filledThumbnail } from '../src/thumbnail/thumbnail-fill.ts';
import type { AssetRef } from '../src/asset-refs.ts';
import { filledPlayer, foundPlayerWithin } from '../src/scenes/player-fill.ts';
import type { FoundPlayer } from '../src/scenes/player-fill.ts';
import { checkPlayerOverrides } from '../src/styles/player-overrides.ts';

const file = (letter: string): AssetRef => ({
  sha256: letter.repeat(64),
  type: 'png',
  name: `${letter}.png`,
});

const FRAMED = { x: 0, y: 0, scale: 1 };

function user(patch: Partial<OsuUser> = {}): OsuUser {
  return {
    userId: 7,
    username: 'Invented Player',
    countryCode: 'NO',
    avatarUrl: null,
    globalRank: 1234,
    countryRank: 56,
    pp: 4321.5,
    accuracy: 0.9876,
    playCount: 12_345,
    playTimeSeconds: 678 * 3600 + 3599,
    level: 100.5,
    badges: 0,
    badgeList: [],
    coverUrl: null,
    countryName: 'Norway',
    monthlyPlayCounts: [],
    fetchedAt: 1000,
    ...patch,
  };
}

function found(patch: Partial<OsuUser> = {}, pictures: Partial<FoundPlayer> = {}): FoundPlayer {
  return { user: user(patch), avatar: null, cover: null, badges: [], ...pictures };
}

/** The website's data of the replay's own player, of whom the fill must leave nothing. */
const DATA = user({
  badgeList: [
    { imageUrl: 'https://assets.ppy.sh/profile-badges/one.png', description: 'One' },
    { imageUrl: 'https://assets.ppy.sh/profile-badges/two.png', description: 'Two' },
  ],
  monthlyPlayCounts: [
    { month: '2025-01', count: 10 },
    { month: '2025-02', count: 20 },
  ],
});

describe('filledPlayer', () => {
  it('writes each value of the player found, the play time in whole hours', () => {
    expect(filledPlayer(found(), null)).toEqual({
      name: 'Invented Player',
      country: 'NO',
      globalRank: 1234,
      countryRank: 56,
      pp: 4321.5,
      accuracy: 0.9876,
      level: 100.5,
      playCount: 12_345,
      playTime: 678,
      avatar: { asset: null, frame: FRAMED },
      cover: { asset: null, frame: FRAMED },
    });
  });

  it('writes none where the player has none, and leaves out what cannot be written as none', () => {
    const values = filledPlayer(
      found({
        countryCode: null,
        globalRank: null,
        countryRank: null,
        pp: null,
        accuracy: null,
      }),
      null,
    );
    expect(values.country).toBeNull();
    expect(values.globalRank).toBeNull();
    expect(values.countryRank).toBeNull();
    expect(values).not.toHaveProperty('pp');
    expect(values).not.toHaveProperty('accuracy');
    expect(values).not.toHaveProperty('monthly');
    expect(values).not.toHaveProperty('badges');
  });

  it('never writes the place or the pp the play adds', () => {
    const values = filledPlayer(found(), DATA);
    expect(values).not.toHaveProperty('place');
    expect(values).not.toHaveProperty('ppGain');
  });

  it('gives each picture as the player has it, framed afresh', () => {
    const values = filledPlayer(found({}, { avatar: file('a'), cover: file('c') }), null);
    expect(values.avatar).toEqual({ asset: file('a'), frame: FRAMED });
    expect(values.cover).toEqual({ asset: file('c'), frame: FRAMED });
  });

  it('writes 0 for the months of the data the player has not', () => {
    const values = filledPlayer(
      found({
        monthlyPlayCounts: [
          { month: '2025-02', count: 5 },
          { month: '2025-03', count: 7 },
        ],
      }),
      DATA,
    );
    expect(values.monthly).toEqual({ '2025-01': 0, '2025-02': 5, '2025-03': 7 });
  });

  it('writes 0 for every month of the data when the player has no month', () => {
    expect(filledPlayer(found(), DATA).monthly).toEqual({ '2025-01': 0, '2025-02': 0 });
  });

  it('keeps the newest months when there are more than a clip stores', () => {
    const months = Array.from({ length: 700 }, (_, index) => ({
      month: `${1900 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`,
      count: 1,
    }));
    const values = filledPlayer(found({ monthlyPlayCounts: months }), null);
    const kept = Object.keys(values.monthly!).sort();
    expect(kept).toHaveLength(600);
    expect(kept.at(-1)).toBe(months.at(-1)!.month);
    expect(kept[0]).toBe(months[100]!.month);
  });

  it('leaves off the badges of the data and adds those whose picture was had, at most 16', () => {
    const badges = Array.from({ length: 20 }, (_, index) => ({
      picture: file(String.fromCharCode(97 + index)),
      description: `Badge ${index}`,
    }));
    const values = filledPlayer(found({}, { badges }), DATA);
    expect(values.badges!.removed).toEqual(DATA.badgeList.map((badge) => badge.imageUrl));
    expect(values.badges!.added).toHaveLength(16);
    expect(values.badges!.added[0]).toEqual({
      id: 'filled-1',
      picture: badges[0]!.picture,
      label: 'Badge 0',
    });
    expect(new Set(values.badges!.added.map((badge) => badge.id)).size).toBe(16);
  });

  it('cuts a badge’s description and a name at the limit, never inside a character', () => {
    const long = `${'x'.repeat(39)}\u{1F600} with. a dot`;
    const values = filledPlayer(
      found({ username: long }, { badges: [{ picture: file('a'), description: long }] }),
      null,
    );
    expect(values.name).toBe('x'.repeat(39));
    expect(values.badges!.added[0]!.label).toBe('x'.repeat(39));
    const dotted = filledPlayer(
      found({}, { badges: [{ picture: file('a'), description: 'Cup 2.0 winner' }] }),
      null,
    );
    expect(dotted.badges!.added[0]!.label).toBe('Cup 2.0 winner');
  });

  it('gives values a clip may store, whatever the website answered', () => {
    const odd = filledPlayer(
      found(
        {
          username: 'x\0y',
          countryCode: 'Unknown',
          globalRank: 0,
          countryRank: 100_000_000,
          pp: 1e7,
          accuracy: 1,
          playCount: 1e12,
          playTimeSeconds: 1e12,
          level: 100_000,
          monthlyPlayCounts: [
            { month: '2025-13', count: 1 },
            { month: '2025-01', count: 1e12 },
          ],
        },
        { badges: [{ picture: file('a'), description: '' }] },
      ),
      { ...DATA, badgeList: [DATA.badgeList[0]!, DATA.badgeList[0]!] },
    );
    expect(() => checkPlayerOverrides(odd, 'player')).not.toThrow();
    expect(odd.name).toBe('xy');
    expect(odd.country).toBeNull();
    expect(odd.globalRank).toBeNull();
    expect(odd.countryRank).toBeNull();
    expect(odd).not.toHaveProperty('pp');
  });
});

describe('foundPlayerWithin', () => {
  const player = found(
    {},
    {
      avatar: file('a'),
      cover: file('b'),
      badges: [
        { picture: file('c'), description: 'c' },
        { picture: file('a'), description: 'a again' },
        { picture: file('d'), description: 'd' },
      ],
    },
  );
  const used = (count: number): Set<string> =>
    new Set(Array.from({ length: count }, (_, index) => `used-${index}`));

  it('keeps every picture when the project has room', () => {
    expect(foundPlayerWithin(player, used(0))).toEqual({ found: player, left: 0 });
  });

  it('leaves out what does not fit, the avatar first in line, and says how many', () => {
    const within = foundPlayerWithin(player, used(MAX_ASSETS - 1));
    expect(within.found.avatar).toEqual(file('a'));
    expect(within.found.cover).toBeNull();
    expect(within.found.badges.map((badge) => badge.description)).toEqual(['a again']);
    expect(within.left).toBe(3);
  });

  it('counts a file the project names already as taking no room', () => {
    const full = used(MAX_ASSETS - 1).add(file('b').sha256);
    const within = foundPlayerWithin(player, full);
    expect(within.found.cover).toEqual(file('b'));
    expect(within.found.avatar).toBeNull();
    expect(within.left).toBe(4);
  });
});

describe('filledThumbnail', () => {
  const values = filledPlayer(found({}, { avatar: file('a') }), null);
  const design = newThumbnailDesign(CLASSIC_THEME);
  const facts: ThumbnailFacts = {
    values: { player: 'Replay Player', country: 'FI', rank: '7' },
    status: { rank: 7, topPlay: false, misses: 0, sliderBreaks: 0 },
  };

  it('writes the name, the picture and the country of the player, as the design’s own values', () => {
    const filled = filledThumbnail(design, values);
    expect(filled.fields.player).toEqual({ kind: 'manual', value: 'Invented Player' });
    expect(filled.player).toEqual({ avatar: { asset: file('a'), frame: FRAMED }, country: 'NO' });
    const drawn = thumbnailData(facts, filled.fields, filled.player);
    expect(drawn.values).toMatchObject({ player: 'Invented Player', country: 'NO' });
    expect(design.fields.player).toBeUndefined();
  });

  it('leaves the place on the beatmap’s leaderboard the play’s own', () => {
    const filled = filledThumbnail(design, values);
    expect(filled.fields.rank).toBeUndefined();
    expect(thumbnailData(facts, filled.fields, filled.player).values.rank).toBe('7');
  });
});
