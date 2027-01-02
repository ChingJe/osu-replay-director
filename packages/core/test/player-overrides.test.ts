/**
 * The player values a clip can override: what is stored (and refused), which fields a style
 * offers, how the values and the pictures' framing are worked out, and that a clip with none
 * follows the data.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { packPlayerFields } from '../src/style-packs/player-reads.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { playerFieldsOf } from '../src/scenes/stored-options.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import { playerValues, sceneDataForCard, shownPlace } from '../src/scenes/player-values.ts';
import type { PlayerSource } from '../src/scenes/player-values.ts';
import {
  PICTURE_FRAME_LIMITS,
  framedPictureRect,
  movedPictureFrame,
  zoomedPictureFrame,
} from '../src/styles/picture-frame.ts';
import { checkPlayerOverrides } from '../src/styles/player-overrides.ts';
import { playerFieldsOfNames, playerNamesInText } from '../src/styles/player-names.ts';
import type { PlayerOverrides } from '../src/styles/player-overrides.ts';
import type { OsuUser } from '../src/api-osu.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';

const FILE = { sha256: 'a'.repeat(64), type: 'png' as const, name: 'me.png' };
const FRAME = { x: 0.25, y: -0.5, scale: 2 };

const problem = (value: unknown): string | null => {
  try {
    checkPlayerOverrides(value, 'player');
    return null;
  } catch (error) {
    return (error as Error).message;
  }
};

describe('what a clip may store of the player', () => {
  it('takes each field with a value of its kind', () => {
    const valid: PlayerOverrides[] = [
      { name: 'Someone' },
      { avatar: { asset: FILE, frame: FRAME } },
      { avatar: { asset: null, frame: { x: 0, y: 0, scale: 1 } } },
      { country: 'FI' },
      { country: null },
      { globalRank: 1234, countryRank: null, place: 3 },
      { pp: 4321.5, accuracy: 0.9876, level: 100.5, playCount: 12_345, playTime: 678 },
      { cover: { asset: FILE, frame: FRAME } },
      { avatar: { asset: { ...FILE, type: 'gif' }, frame: FRAME } },
    ];
    for (const player of valid) expect(problem(player), JSON.stringify(player)).toBeNull();
  });

  it.each([
    ['an empty set', {}],
    ['a field that is not one', { nickname: 'x' }],
    ['a name that is too long', { name: 'x'.repeat(41) }],
    ['a name that is not text', { name: 5 }],
    ['a country in lower case', { country: 'fi' }],
    ['a three-letter country', { country: 'FIN' }],
    ['a rank of zero', { globalRank: 0 }],
    ['a rank with a fraction', { countryRank: 1.5 }],
    ['a place beyond the limit', { place: 10_000 }],
    ['an accuracy above 1', { accuracy: 1.5 }],
    ['a negative pp', { pp: -1 }],
    ['a play time with a fraction', { playTime: 1.5 }],
    ['a picture that is a video', { avatar: { asset: { ...FILE, type: 'mp4' }, frame: FRAME } }],
    ['a picture with no framing', { avatar: { asset: FILE } }],
    [
      'a picture scaled below its frame',
      { avatar: { asset: FILE, frame: { ...FRAME, scale: 0.5 } } },
    ],
    [
      'a picture scaled beyond the limit',
      { cover: { asset: FILE, frame: { ...FRAME, scale: 5 } } },
    ],
    ['a picture moved out of its range', { cover: { asset: FILE, frame: { ...FRAME, x: 1.5 } } }],
    ['a framing with another field', { avatar: { asset: FILE, frame: { ...FRAME, angle: 1 } } }],
  ])('refuses %s, and fills in or clamps nothing', (_what, value) => {
    expect(problem(value)).not.toBeNull();
  });

  it('keeps the limits of the framing the editor and the drawing use', () => {
    expect(PICTURE_FRAME_LIMITS.scale).toEqual({ min: 1, max: 4 });
    expect(PICTURE_FRAME_LIMITS.offset).toEqual({ min: -1, max: 1 });
  });
});

describe('where a framed picture lies in its frame', () => {
  const frame = { w: 100, h: 100 };
  const wide = { w: 400, h: 200 };

  it('covers the frame and is centred with the default framing', () => {
    expect(framedPictureRect(frame, wide, { x: 0, y: 0, scale: 1 })).toEqual({
      x: -50,
      y: 0,
      w: 200,
      h: 100,
    });
  });

  it('scales up around the middle and moves by the share of what overflows', () => {
    const scaled = framedPictureRect(frame, wide, { x: 0, y: 0, scale: 2 });
    expect(scaled).toEqual({ x: -150, y: -50, w: 400, h: 200 });
    // Fully to one side: that edge of the picture meets the frame's.
    expect(framedPictureRect(frame, wide, { x: -1, y: 0, scale: 1 }).x).toBeCloseTo(0, 9);
    expect(framedPictureRect(frame, wide, { x: 1, y: 0, scale: 1 }).x).toBe(-100);
  });

  it('always covers the frame, whatever the framing within its limits', () => {
    for (const scale of [1, 1.7, 4]) {
      for (const x of [-1, -0.3, 0, 1]) {
        for (const y of [-1, 0.6, 1]) {
          const at = framedPictureRect({ w: 282, h: 54 }, { w: 90, h: 160 }, { x, y, scale });
          expect(at.x).toBeLessThanOrEqual(0 + 1e-9);
          expect(at.y).toBeLessThanOrEqual(0 + 1e-9);
          expect(at.x + at.w).toBeGreaterThanOrEqual(282 - 1e-9);
          expect(at.y + at.h).toBeGreaterThanOrEqual(54 - 1e-9);
        }
      }
    }
  });
});

describe('which fields a style offers', () => {
  it('are the player names the names of the style read, with their texts', () => {
    expect(
      playerFieldsOfNames(['player.name.text', 'player.countryName', 'online.leaderboardRank']),
    ).toEqual(['name', 'country', 'place']);
    expect(
      playerFieldsOfNames([
        'player.badgeImages',
        'player.monthlyPlays.ticks',
        'online.totalPp',
        'beatmap.title',
      ]),
    ).toEqual(['badges', 'monthly', 'ppGain']);
    // The lists of the best scores and the judgements are not player values.
    expect(playerFieldsOfNames(['online.topPlays', 'play.judgements', 'beatmap.title'])).toEqual(
      [],
    );
  });

  it('are those of the tokens a text writes: {player} is the name', () => {
    expect(playerNamesInText('{player} #{rank} {pp}')).toEqual([
      'player.name',
      'online.leaderboardRank',
      'pp',
    ]);
    expect(playerNamesInText('{player.pp} {player}')).toEqual(['player.pp', 'player.name']);
  });

  it('are listed for the built-in styles by what they draw', () => {
    const of = (
      type: 'playerCard' | 'results' | 'leaderboard' | 'pp' | 'beatmapCard',
      id: string,
    ) => playerFieldsOf(BUILTIN_STYLES, { shape: 'horizontal', type, styleId: id, options: {} });
    expect(of('playerCard', 'builtin:playerCard.arc')).toContain('cover');
    expect(of('playerCard', 'builtin:playerCard.arc')).not.toContain('place');
    expect(of('results', 'builtin:results.arc')).toEqual([
      'name',
      'avatar',
      'globalRank',
      'pp',
      'place',
    ]);
    expect(of('leaderboard', 'builtin:leaderboard.arc')).toEqual(['name', 'avatar']);
    // What draws no player offers nothing.
    expect(of('pp', 'builtin:pp.classic')).toEqual([]);
    expect(of('beatmapCard', 'builtin:beatmapCard.arc')).toEqual([]);
  });

  it('follow what a text writes: a name in its template, and a place', () => {
    const text = BUILTIN_STYLES.stylesOf('text')[0]!;
    const template = text.options.find((spec) => spec.kind === 'template')!.key;
    const of = (line: string) =>
      playerFieldsOf(BUILTIN_STYLES, {
        shape: 'horizontal',
        type: 'text',
        styleId: text.id,
        options: { [template]: line },
      });
    expect(of('Plain words')).toEqual([]);
    expect(of('{player} is #{rank}')).toEqual(['name', 'place']);
    expect(of('{player.pp}pp')).toEqual(['pp']);
  });

  it('are the third-party style’s own: those its pack reads', () => {
    const pack = (nodes: object, vars: object = {}): StylePackManifest =>
      ({ vars, root: nodes, keyframes: {} }) as unknown as StylePackManifest;
    expect(
      packPlayerFields(pack({ text: '{player.name}', image: { value: 'player.avatar' } })),
    ).toEqual(['name', 'avatar']);
    // The tail of a longer name is not the name.
    expect(packPlayerFields(pack({ value: 'x.player.pp', other: 'myplayer.country' }))).toEqual([]);
    // A leaderboard pack that draws each row's name and picture shows the player's own row.
    expect(
      packPlayerFields(pack({ for: 'leaderboard.rows', text: 'item.name', image: 'item.avatar' })),
    ).toEqual(['name', 'avatar']);
    const own: StyleDefinition = {
      id: 'test:text.mine',
      type: 'text',
      name: 'Mine',
      needs: [],
      options: [],
      players: ['pp', 'name'],
    };
    expect(
      playerFieldsOf(registryWithPacks(BUILTIN_STYLES, [own]), {
        shape: 'horizontal',
        type: 'text',
        styleId: own.id,
        options: {},
      }),
    ).toEqual(['name', 'pp']);
  });
});

const USER = {
  countryCode: 'JP',
  countryName: 'Japan',
  globalRank: 1834,
  countryRank: 41,
  pp: 7412,
  accuracy: 0.9871,
  level: 101.4,
  playCount: 48_211,
  playTimeSeconds: 1320 * 3600,
} as unknown as OsuUser;
const SOURCE: PlayerSource = { name: 'Replay Name', online: USER };

describe('what a clip shows of the player', () => {
  it('is the data’s when the clip has no values of its own', () => {
    const values = playerValues(undefined, SOURCE);
    expect(values).toMatchObject({
      name: 'Replay Name',
      country: 'JP',
      countryName: 'Japan',
      globalRank: 1834,
      countryRank: 41,
      pp: 7412,
      accuracy: 0.9871,
      level: 101.4,
      playCount: 48_211,
      playTimeSeconds: 1320 * 3600,
      avatar: { source: 'data' },
      cover: { source: 'data' },
    });
  });

  it('is the clip’s own for each field it has, and the data’s for the rest', () => {
    const player: PlayerOverrides = {
      name: 'Someone',
      country: 'FI',
      globalRank: 5,
      pp: 100,
      accuracy: 0.5,
      level: 7,
      playCount: 9,
      playTime: 2,
    };
    const values = playerValues(player, SOURCE);
    expect(values).toMatchObject({
      name: 'Someone',
      country: 'FI',
      countryName: 'Finland',
      globalRank: 5,
      countryRank: 41,
      pp: 100,
      accuracy: 0.5,
      level: 7,
      playCount: 9,
      playTimeSeconds: 2 * 3600,
    });
  });

  it('can say there is none: a country or a rank of null, and a picture of none', () => {
    const values = playerValues(
      { country: null, globalRank: null, avatar: { asset: null, frame: { x: 0, y: 0, scale: 1 } } },
      SOURCE,
    );
    expect(values).toMatchObject({
      country: null,
      countryName: null,
      globalRank: null,
      avatar: null,
    });
    expect(values.countryRank).toBe(41);
  });

  it('shows a picture of the clip’s own with its framing', () => {
    expect(playerValues({ cover: { asset: FILE, frame: FRAME } }, SOURCE).cover).toEqual({
      source: 'own',
      asset: FILE,
      frame: FRAME,
    });
  });

  it('has no profile value the data has not got and the clip did not give', () => {
    const none = playerValues({ name: 'x' }, { name: 'Auto', online: null });
    expect(none).toMatchObject({
      pp: null,
      country: null,
      globalRank: null,
      playTimeSeconds: null,
    });
    expect(playerValues({ pp: 10 }, { name: 'Auto', online: null }).pp).toBe(10);
  });

  it('gives a card the values typed for it and shares nothing', () => {
    const data = {
      player: { name: 'A', online: USER },
      online: { leaderboardRank: 7, leaderboardFilter: 'DT' },
    } as unknown as SceneData;
    const before = JSON.stringify(data);
    const typed = sceneDataForCard(data, { player: { name: 'B', place: 2 } });
    expect(typed.player.overrides).toEqual({ name: 'B', place: 2 });
    // The data every card shares is not changed, and a card with no values of its own is the data.
    expect(JSON.stringify(data)).toBe(before);
    expect(sceneDataForCard(data, {})).toBe(data);
  });

  it('writes the place typed for a card, with no mods filter, with or without the website’s data', () => {
    const online = { leaderboardRank: 7, leaderboardFilter: 'DT' };
    const base = (data: object) => ({ player: { name: 'A', online: null }, ...data }) as SceneData;
    // The card's own board, when no place was typed.
    expect(shownPlace(base({ online }))).toEqual({ rank: 7, filter: 'DT' });
    expect(shownPlace(base({ online: null }))).toEqual({ rank: null, filter: null });
    // A typed place is the user's value: it shows without the website, and has no filter.
    const typed = (value: number | null, data: object) =>
      shownPlace(sceneDataForCard(base(data), { player: { place: value } }));
    expect(typed(2, { online })).toEqual({ rank: 2, filter: null });
    expect(typed(2, { online: null })).toEqual({ rank: 2, filter: null });
    expect(typed(null, { online })).toEqual({ rank: null, filter: null });
  });
});

describe('the framing a picture is moved and zoomed by', () => {
  const frame = { w: 100, h: 100 };
  const picture = { w: 400, h: 200 };
  const start = { x: 0, y: 0, scale: 1 };

  it('follows the pointer along the side the picture overflows', () => {
    // 400x200 covering 100x100 is 200x100: 100 px overflow across, none down.
    const next = movedPictureFrame(frame, picture, start, 25, 30);
    // Picture right by 25 px of an overflow of 100 px (x = -1 is its right edge): -0.5.
    expect(next).toEqual({ x: -0.5, y: 0, scale: 1 });
  });

  it('stays within the limits and cannot move a side it fits', () => {
    expect(movedPictureFrame(frame, picture, start, 10_000, 0).x).toBe(-1);
    expect(movedPictureFrame(frame, picture, start, -10_000, 0).x).toBe(1);
    expect(movedPictureFrame(frame, picture, start, 0, 40).y).toBe(0);
    // Zoomed in, the other side overflows too.
    expect(movedPictureFrame(frame, picture, { ...start, scale: 2 }, 0, 25).y).toBeCloseTo(-0.5);
  });

  it('zooms by the wheel within the scale limits', () => {
    expect(zoomedPictureFrame(start, -100).scale).toBeGreaterThan(1);
    expect(zoomedPictureFrame(start, 100).scale).toBe(1);
    expect(zoomedPictureFrame({ ...start, scale: 4 }, -1000).scale).toBe(4);
    // Only the scale changes.
    expect(zoomedPictureFrame({ x: 0.3, y: -0.2, scale: 2 }, -50)).toMatchObject({
      x: 0.3,
      y: -0.2,
    });
  });
});
