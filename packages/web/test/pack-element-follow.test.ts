/**
 * A leaderboard pack that follows the play, drawn by a `PackElement`: the rows at the places the
 * time gives them (in the middle of a swap too), the same picture at a time however the playback
 * came to it (a seek, the preview and an export are all a function of the time), the pictures of
 * every player loaded though only a few rows are in the window, and a leaderboard that is replaced.
 */
import {
  CLASSIC_THEME,
  LazyPackPlay,
  PackPlayData,
  createRules,
  leaderboardPlaceSource,
  validateStylePack,
  widgetFrameAt,
  type LiveValues,
  type OsuScore,
  type PlayRecord,
  type StylePackManifest,
  type WidgetSources,
} from '@ord/core';
import { Rectangle, Texture } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { solidPng } from '../../../test-support/images.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { PictureDecoder } from '../src/render/media/asset-media.ts';
import { pictureKey } from '../src/render/media/pictures.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { HudElement } from '../src/render/hud/element.ts';
import type { HudState } from '../src/render/types.ts';
import { PackElement } from '../src/render/pack/pack-element.ts';
import { packResources, preparePacks } from '../src/render/pack/pack-resources.ts';
import { checkpoints, differencesAt, shownText, update } from './element-history.ts';
import { playedFrames } from './hud-play-frames.ts';
import type { Frame } from './hud-play-frames.ts';

fakeTextMeasuring();

const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };
const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };
const AVATAR = 'f'.repeat(64);

/** The pack: a window of 5 rows of 40 px with a picture, a place and a name on each. */
function manifest(): StylePackManifest {
  return {
    format: 'osu-replay-director/style',
    formatVersion: 2,
    id: 'example:leaderboard.follow',
    type: 'leaderboard',
    name: 'Follow',
    version: '1.0.0',
    author: 'example',
    license: 'CC0-1.0',
    box: { width: 300, height: 260, resize: 'scale' },
    place: { x: 0, y: 0 },
    follow: { rows: 5, anchor: 'bottom', duration: 300 },
    root: [
      {
        type: 'group',
        id: 'window',
        width: 'box.width',
        height: 'follow.height * 40',
        clip: true,
        children: [
          {
            type: 'text',
            id: 'gap',
            text: '⋮',
            x: 20,
            y: 'follow.gap.slot * 40 + 20',
            opacity: 'follow.gap.opacity',
            size: 16,
          },
          {
            type: 'repeat',
            id: 'rows',
            each: 'follow.rows',
            max: 8,
            item: {
              type: 'group',
              id: 'row',
              y: 'item.slot * 40',
              opacity: 'item.fade',
              width: 300,
              height: 40,
              children: [
                {
                  type: 'rect',
                  id: 'back',
                  width: 300,
                  height: 36,
                  fill: 'item.live ? #2e455a : #0c0e14',
                },
                {
                  type: 'image',
                  id: 'avatar',
                  x: 30,
                  y: 4,
                  width: 28,
                  height: 28,
                  src: 'item.avatar',
                  fit: 'cover',
                },
                {
                  type: 'text',
                  id: 'rank',
                  x: 4,
                  y: 18,
                  valign: 'middle',
                  text: '{item.rank.text}',
                  size: 14,
                },
                {
                  type: 'text',
                  id: 'name',
                  x: 66,
                  y: 18,
                  valign: 'middle',
                  text: '{item.name}',
                  size: 14,
                },
              ],
            },
          },
        ],
      },
    ],
  } as unknown as StylePackManifest;
}

// ---- the data of the play the pack reads ----------------------------------------------------

const COUNT = 12;
/** The website's scores: 12 of them, 290 pp down to 180 pp, from a request that came back full. */
const SCORES = Array.from({ length: COUNT }, (_, i) => ({
  scoreId: i + 1,
  user: { userId: i + 1, username: `Player${i + 1}`, countryCode: 'NZ', avatarUrl: null },
  mods: [],
  statistics: { miss: 0 },
  maxCombo: 400,
  accuracy: 0.98,
  rank: 'A',
  pp: 290 - i * 10,
  totalScore: 900_000 - i * 10_000,
  legacyTotalScore: 900_000 - i * 10_000,
})) as unknown as OsuScore[];

/** The play's pp at its points: it passes a score or a few at once, falls back, and climbs again. */
const POINTS = [
  [1000, 40],
  // Above the lowest of the 12 rows: the place is known from here (it is not below all of them).
  [1500, 183],
  [2000, 185],
  [2150, 205],
  [2700, 225],
  [4500, 255],
  [4600, 256],
  [4700, 281],
  // Falls back past three scores.
  [6500, 215],
  [9000, 300],
].map(([time, pp]) => ({ time: time!, starRating: 5, pp: pp!, fcPp: 320 }));

function sourcesOf(avatars: boolean): WidgetSources {
  const board = { scores: SCORES, limits: [SCORES[COUNT - 1]!], order: 'pp' };
  return {
    client: 'stable',
    mods: [],
    clockRate: 1,
    firstObjectTime: 0,
    lastObjectEnd: 14_000,
    introStart: 0,
    bpm: [],
    difficulty: null,
    performance: { points: POINTS, finalPp: 300, fcPp: 320, ssPp: 330, calculatorVersion: 'test' },
    boards: () => board,
    player: null,
    playerName: 'You',
    avatars: avatars ? SCORES.map((score) => ({ userId: score.user.userId, sha256: AVATAR })) : [],
    markedFailTime: null,
    sliderBreakTimes: [],
  } as unknown as WidgetSources;
}

const LIVE = { score: 0, accuracy: 1, combo: 0, maxCombo: 0, health: 1, grade: 'A' } as LiveValues;
const RECORD = { scores: [] } as unknown as PlayRecord;

/** A play whose places are worked out from the sources of the frame that asks. */
function playOf(): LazyPackPlay {
  return new LazyPackPlay(
    () =>
      new PackPlayData(
        1,
        new Map(),
        new Map(),
        null,
        new Map(),
        new Map(),
        leaderboardPlaceSource(RECORD),
      ),
  );
}

/** The frames of a play, with the leaderboard and the record of the places read from `sources`. */
function framesOf(sources: WidgetSources, play: LazyPackPlay = playOf()): Frame[] {
  return playedFrames(createRules({ client: 'stable' }), 50, 11_000).map(({ time, hud }) => ({
    time,
    hud: {
      ...hud,
      widgetSources: sources,
      packPlay: play,
      widgets: widgetFrameAt(sources, LIVE, time),
    } satisfies HudState,
  }));
}

// ---- the element ----------------------------------------------------------------------------

/** The keys of the pictures asked for, to see which players' pictures are loaded. */
const fetched: string[] = [];

const media = new AssetMedia({
  fetch: async (key) => {
    fetched.push(key);
    return key === pictureKey(AVATAR) ? solidPng(2, 1, [255, 0, 0, 255]) : null;
  },
  still: async () =>
    new Texture({
      source: Texture.WHITE.source,
      frame: new Rectangle(0, 0, 1, 1),
      orig: new Rectangle(0, 0, 200, 100),
      label: 'avatar',
    }),
  animation: async () => {
    throw new Error('no animations here');
  },
} satisfies PictureDecoder);

const source = { manifest: manifest(), sha256: null } as const;

function make(): HudElement {
  const element = new PackElement({
    pack: source,
    options: {},
    theme: CLASSIC_THEME,
    hitWindows: WINDOWS,
    media,
    background: () => null,
  });
  element.setVisible(true);
  element.layout(FULL_HD);
  return element;
}

describe('a leaderboard pack that follows the play', () => {
  const played = framesOf(sourcesOf(true));
  const at = (time: number): Frame => played.find((frame) => frame.time === time)!;

  beforeAll(async () => {
    await preparePacks([source]);
    await media.use(pictureKey(AVATAR)).loaded;
  });
  afterAll(() => packResources(source).retire(true));

  it('is a valid pack', () => {
    const result = validateStylePack(JSON.parse(JSON.stringify(manifest())), ['style.json']);
    expect(result.ok ? [] : result.errors).toEqual([]);
  });

  it('shows the rows of the window, the play last, and changes as the play passes scores', () => {
    const part = make();
    const shown = new Set<string>();
    const times = [0, 1600, 2300, 3000, 4800, 6600, 9500, 10_950];
    for (const time of times) {
      update(part, at(time));
      shown.add(shownText(part));
    }
    part.destroy();
    expect(shown.size).toBe(times.length);
  });

  it('shows the same after a fresh update as after the frames before it, in the middle of a swap too', () => {
    const failures: string[] = [];
    // The swaps start at the points above and last 300 ms or more: frames inside and between them.
    const swaps = [1050, 1550, 2050, 2200, 2750, 4550, 4650, 6550, 6900, 9050, 9300];
    for (const time of swaps) {
      const index = played.findIndex((frame) => frame.time === time);
      expect(index, `a frame at ${time} ms`).toBeGreaterThan(0);
      const found = differencesAt(make, played, index);
      if (found.length > 0) failures.push(`at ${time} ms: differs after ${found.join(', ')}`);
    }
    for (const index of checkpoints(played.length)) {
      const found = differencesAt(make, played, index);
      if (found.length > 0)
        failures.push(`at ${played[index]!.time} ms: differs after ${found.join(', ')}`);
    }
    expect(failures).toEqual([]);
  });

  it('shows the same picture at a time after going back to it from later ones', () => {
    const part = make();
    const times = [1500, 2150, 4650, 6600];
    const first = times.map((time) => {
      update(part, at(time));
      return shownText(part);
    });
    for (const time of [10_000, 3000, 9000]) update(part, at(time));
    const again = [...times].reverse().map((time) => {
      update(part, at(time));
      return shownText(part);
    });
    part.destroy();
    expect(again).toEqual([...first].reverse());
  });

  it('loads the picture of every player when the list is known, not only those in the window', () => {
    fetched.length = 0;
    const own = new AssetMedia({
      fetch: async (key) => {
        fetched.push(key);
        return solidPng(2, 1, [255, 0, 0, 255]);
      },
      still: async () => Texture.WHITE,
      animation: async () => {
        throw new Error('no animations here');
      },
    } satisfies PictureDecoder);
    const distinct = SCORES.map((score, i) => ({
      userId: score.user.userId,
      sha256: String(i).padStart(64, '0'),
    }));
    const part = new PackElement({
      pack: source,
      options: {},
      theme: CLASSIC_THEME,
      hitWindows: WINDOWS,
      media: own,
      background: () => null,
    });
    part.setVisible(true);
    update(part, {
      time: 0,
      hud: { ...at(0).hud, widgetSources: { ...sourcesOf(false), avatars: distinct } },
    });
    // The window shows 5 rows; all 12 players' pictures are asked for from the first frame.
    expect(new Set(fetched).size).toBe(COUNT);
    part.destroy();
  });

  it('follows another leaderboard when it is replaced', () => {
    const replaced = sourcesOf(true);
    // The same play on a leaderboard where it stands higher: 20 pp more to every score less.
    const lowerBoard = {
      scores: SCORES.map((score) => ({ ...score, pp: (score.pp ?? 0) - 100 })),
      limits: [],
      order: 'pp',
    };
    const lower = { ...replaced, boards: () => lowerBoard } as unknown as WidgetSources;
    const before = framesOf(replaced);
    const after = framesOf(lower);
    const part = make();
    update(
      part,
      before.find((frame) => frame.time === 6600)!,
    );
    const first = shownText(part);
    update(
      part,
      after.find((frame) => frame.time === 6600)!,
    );
    const second = shownText(part);
    part.destroy();
    expect(second).not.toBe(first);
  });

  it('pairs the names of a frame with the places of its own leaderboard, whichever was loaded last', () => {
    const kept = sourcesOf(true);
    const replacedBoard = {
      scores: SCORES.map((score) => ({ ...score, pp: (score.pp ?? 0) - 100 })),
      limits: [],
      order: 'pp',
    };
    const replaced = { ...kept, boards: () => replacedBoard } as unknown as WidgetSources;
    // One play of the session, drawing the frames of the old leaderboard and of the new one in turn:
    // as when a frame is drawn again from its state just after another leaderboard was loaded.
    const play = playOf();
    const oldFrames = framesOf(kept, play);
    const newFrames = framesOf(replaced, play);
    const alone = (frames: Frame[], time: number): string => {
      const part = make();
      update(
        part,
        frames.find((frame) => frame.time === time)!,
      );
      const shown = shownText(part);
      part.destroy();
      return shown;
    };
    const aloneOld = [6600, 9500].map((time) => alone(framesOf(kept), time));
    const aloneNew = [6600, 9500].map((time) => alone(framesOf(replaced), time));
    expect(aloneNew).not.toEqual(aloneOld);
    const part = make();
    const shown: string[] = [];
    for (const [frames, time] of [
      [oldFrames, 6600],
      [newFrames, 6600],
      [oldFrames, 9500],
      [newFrames, 9500],
      [oldFrames, 6600],
    ] as const) {
      update(
        part,
        frames.find((frame) => frame.time === time)!,
      );
      shown.push(shownText(part));
    }
    part.destroy();
    expect(shown).toEqual([aloneOld[0], aloneNew[0], aloneOld[1], aloneNew[1], aloneOld[0]]);
  });
});
