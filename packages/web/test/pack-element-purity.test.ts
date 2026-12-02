/**
 * A style pack that uses every kind of node and every kind of value shows a function of the frame
 * alone: the display of a `PackElement` after a fresh first update at `t` is the display after it
 * was updated through the frames before `t`, or through a few of them. The export relies on it
 * (a stretch of frames it goes through without drawing does not update the elements), and a pack
 * a user installs can be made of anything the format allows, so this pack is written to touch
 * all of it: a clipped group, rectangles with a radius, stroke and shadow, an ellipse, polygons
 * (a fixed one, one that follows a list, a stroked line), pictures that are nine-sliced and
 * plain (one place that changes from one to the other), texts that wrap, with a shadow, a letter
 * spacing and a blend, numbers smoothed with `transition()`, and a leaderboard whose rows move
 * and show profile pictures.
 */
import {
  CLASSIC_THEME,
  LazyPackPlay,
  createRules,
  PackPlayData,
  validateStylePack,
  type LeaderboardRow,
  type ListHistory,
  type StylePackManifest,
  type WidgetSources,
} from '@ord/core';
import { Rectangle, Texture } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import type { HudElement } from '../src/render/hud/element.ts';
import { PackElement } from '../src/render/pack/pack-element.ts';
import { leaderboardRowItems } from '../src/render/pack/leaderboard-items.ts';
import { packResources, preparePacks } from '../src/render/pack/pack-resources.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { PictureDecoder } from '../src/render/media/asset-media.ts';
import { pictureKey } from '../src/render/media/pictures.ts';
import { computeLayout } from '../src/render/layout.ts';
import { solidPng } from '../../../test-support/images.ts';
import { useRecordingCanvases } from './recording-canvas.ts';
import { checkpoints, differencesAt, shownText, update } from './element-history.ts';
import { playedFrames } from './hud-play-frames.ts';
import type { Frame } from './hud-play-frames.ts';

fakeTextMeasuring();
useRecordingCanvases();

const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };
const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };

/** A texture of its own, named so that what a sprite shows can be told. */
function picture(label: string, width: number, height: number): Texture {
  return new Texture({
    source: Texture.WHITE.source,
    frame: new Rectangle(0, 0, 1, 1),
    orig: new Rectangle(0, 0, width, height),
    label,
  });
}

const WHITE = '#ffffff';
const AVATAR = 'e'.repeat(64);

/** The pack: every node kind, with the values a frame changes in what each shows. */
function manifest(): StylePackManifest {
  const stroke = { width: 2, colour: 'mod(combo, 2) == 0 ? #ff6666 : theme.accent' };
  return {
    format: 'osu-replay-director/style',
    formatVersion: 1,
    id: 'example:leaderboard.everything',
    type: 'leaderboard',
    name: 'Everything',
    version: '1.0.0',
    author: 'example',
    license: 'CC0-1.0',
    box: { width: 360, height: 420, resize: 'scale' },
    place: { x: 0, y: 0 },
    params: [
      {
        key: 'first',
        kind: 'image',
        label: 'First',
        default: 'frame',
        choices: ['frame', 'plain'],
      },
      {
        key: 'second',
        kind: 'image',
        label: 'Second',
        default: 'plain',
        choices: ['frame', 'plain'],
      },
    ],
    vars: {
      now: 'transition(pp, 400ms, out-quint)',
      fcNow: 'transition(pp.fcNow, 600ms, out-cubic)',
      shown: "take(leaderboard.rows, 6, 'live')",
    },
    assets: {
      frame: { file: 'images/frame.png', slice: [4, 4, 4, 4] },
      plain: { file: 'images/plain.png' },
    },
    root: [
      {
        type: 'group',
        id: 'board',
        visible: 'leaderboard.rows != null',
        width: 'box.width',
        height: 'box.height',
        clip: true,
        radius: ['mod(combo, 3) + 8', 16, 8, 16],
        children: [
          {
            type: 'rect',
            id: 'plate',
            width: 'box.width',
            height: 'box.height',
            radius: ['mod(combo, 3) + 4', 12, 6, 12],
            fill: 'alpha(#101820, 0.8)',
            stroke,
            shadow: { x: 2, y: 3, blur: 6, colour: 'alpha(#000000, 0.5)' },
          },
          {
            type: 'rect',
            id: 'bar',
            x: 10,
            y: 10,
            width: 'min(340, var(--now) / 4)',
            height: 10,
            radius: 3,
            fill: 'theme.accent',
            blend: 'add',
            opacity: 'clamp(hp, 0.2, 1)',
          },
          {
            type: 'ellipse',
            id: 'dial',
            x: 280,
            y: 'var(--fcNow) / 10',
            width: 'clamp(20, combo * 3, 60)',
            height: 30,
            fill: 'mix(#ff4466, #44aaff, hp)',
            stroke: { width: 1, colour: WHITE },
            rotate: 'combo',
            origin: ['50%', '50%'],
          },
          {
            type: 'polygon',
            id: 'fixed',
            x: 10,
            y: 30,
            points: [
              [0, 0],
              ['hp * 80', 20],
              [60, 'mod(combo, 20)'],
              [20, 40],
            ],
            fill: 'alpha(#ffaa00, 0.6)',
            stroke: { width: 3, colour: '#ffaa00', cap: 'round', join: 'bevel' },
          },
          {
            type: 'polygon',
            id: 'line',
            x: 100,
            y: 30,
            each: 'var(--shown)',
            pointX: 'index * 30',
            pointY: '(item.pp ?? 0) / 8 + item.rank',
            close: 'none',
            stroke: { width: 2, colour: '#88ff88', cap: 'square', join: 'miter' },
            trimEnd: 'clamp(hp, 0.3, 1)',
          },
          {
            type: 'image',
            id: 'switching',
            x: 10,
            y: 80,
            width: 'mod(combo, 2) == 0 ? 60 : 80',
            height: 40,
            src: 'pick(mod(combo, 2), var(--first), var(--second))',
            fit: 'cover',
            radius: [4, 4, 4, 4],
            stroke: { width: 2, colour: '#ffffff' },
            tint: 'hp < 0.5 ? #ff8888 : #ffffff',
          },
          {
            type: 'image',
            id: 'framed',
            x: 100,
            y: 80,
            width: 'mod(combo, 3) == 0 ? 80 : 100',
            height: 40,
            src: 'frame',
          },
          {
            type: 'image',
            id: 'flat',
            x: 190,
            y: 80,
            width: 60,
            height: 40,
            src: 'plain',
            fit: 'contain',
            radius: 0,
          },
          {
            type: 'text',
            id: 'wrapped',
            x: 10,
            y: 130,
            width: 120,
            height: 50,
            wrap: 'mod(combo, 4) < 2',
            align: 'center',
            text: 'Wrapped text of {thousands(score)} points at {combo}x',
            size: 14,
            weight: 600,
            letterSpacing: 'mod(combo, 3)',
            colour: WHITE,
            shadow: { x: 'mod(combo, 3)', y: 2, blur: 3, colour: 'alpha(#000000, 0.7)' },
          },
          {
            type: 'text',
            id: 'smooth',
            x: 350,
            y: 140,
            align: 'right',
            valign: 'middle',
            text: '{thousands(var(--now))} / {thousands(var(--fcNow))}',
            font: 'theme.numbers',
            size: 18,
            italic: true,
            colour: 'theme.text',
            tint: 'hp < 0.5 ? #ff8888 : #ffffff',
            blend: 'screen',
          },
          {
            type: 'repeat',
            id: 'rows',
            each: 'var(--shown)',
            max: 10,
            key: "item.live ? 'live' : item.name",
            move: { duration: '300ms', easing: 'out-cubic' },
            item: {
              type: 'group',
              id: 'row',
              x: 10,
              y: 'slot * 40 + 190',
              width: 340,
              height: 36,
              children: [
                {
                  type: 'rect',
                  id: 'back',
                  width: 340,
                  height: 36,
                  radius: 4,
                  fill: 'item.live ? #2e455a : #0c0e14',
                },
                {
                  type: 'rect',
                  id: 'stand-in',
                  visible: 'item.avatar == null',
                  x: 4,
                  y: 4,
                  width: 28,
                  height: 28,
                  radius: 2,
                  fill: 'pick(mod(hash(item.name), 3), #4f6a8a, #5a7a62, #76608a)',
                },
                {
                  type: 'image',
                  id: 'avatar',
                  x: 4,
                  y: 4,
                  width: 28,
                  height: 28,
                  src: 'item.avatar',
                  fit: 'cover',
                  radius: 2,
                },
                {
                  type: 'text',
                  id: 'name',
                  x: 40,
                  y: 18,
                  valign: 'middle',
                  text: '#{item.rank} {ellipsis(item.name, 10)}',
                  size: 14,
                  colour: WHITE,
                },
                {
                  type: 'text',
                  id: 'value',
                  x: 330,
                  y: 18,
                  align: 'right',
                  valign: 'middle',
                  text: "{item.pp == null ? '—' : thousands(item.pp)}pp",
                  size: 14,
                  colour: 'theme.text',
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

const NAMES = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf'];
/** When the live row takes its next place up the board, in beatmap ms. */
const MOVES_EVERY = 2500;

/** The board at `time`: the live row climbs one place every `MOVES_EVERY` ms. */
function rowsAt(time: number): LeaderboardRow[] {
  const place = Math.max(0, NAMES.length - 1 - Math.floor(Math.max(0, time) / MOVES_EVERY));
  const others = NAMES.slice(0, NAMES.length - 1);
  const names = [...others.slice(0, place), 'You', ...others.slice(place)];
  return names.map((name, index) => ({
    rank: index + 1,
    username: name,
    userId: name === 'You' ? null : NAMES.indexOf(name) % 2 === 0 ? NAMES.indexOf(name) + 1 : 0,
    pp: name === 'You' ? Math.round(150 + time / 40) : 400 - NAMES.indexOf(name) * 40,
    score: 1_000_000 - index * 100_000,
    total: 1_000_000 - index * 100_000,
    accuracy: 0.99 - index * 0.01,
    maxCombo: 500 - index * 10,
    misses: index,
    mods: index % 2 === 0 ? ['HD', 'CL'] : [],
    grade: index % 2 === 0 ? 'S' : 'A',
    live: name === 'You',
  }));
}

const SOURCES = {
  client: 'stable',
  mods: [],
  clockRate: 1,
  firstObjectTime: 0,
  lastObjectEnd: 14_000,
  introStart: 0,
  bpm: [],
  difficulty: null,
  performance: null,
  boards: () => ({ scores: [], order: 'pp' }),
  player: null,
  playerName: 'You',
  // Every other row has a profile picture.
  avatars: [1, 3, 5, 7].map((userId) => ({ userId, sha256: AVATAR })),
  markedFailTime: null,
  sliderBreakTimes: [],
} as unknown as WidgetSources;

/** The pp over the play, a step every second. */
function track(scale: number) {
  const times = Array.from({ length: 15 }, (_, k) => k * 1000);
  return { initial: 0, times, values: times.map((time) => 20 + time / scale) };
}

/** What the pack can know of the play's past: the rows' moves and the numbers it smooths. */
function history(): LazyPackPlay {
  const moments = Array.from({ length: 7 }, (_, k) => k * MOVES_EVERY);
  const moves: ListHistory = {
    times: moments,
    states: moments.map((time) => leaderboardRowItems(rowsAt(time), SOURCES, 'stable')),
  };
  return new LazyPackPlay(
    () =>
      new PackPlayData(
        1,
        new Map(),
        new Map(),
        null,
        new Map([['leaderboard.rows', () => moves]]),
        new Map([
          ['pp', () => track(30)],
          ['pp.fcNow', () => track(20)],
        ]),
      ),
  );
}

/** The frames of a play with the board and the numbers the pack reads put in them. */
function frames(client: 'stable' | 'lazer'): Frame[] {
  const play = history();
  return playedFrames(createRules({ client }), 50, 14_000).map(({ time, hud }) => ({
    time,
    hud: {
      ...hud,
      widgetSources: SOURCES,
      packPlay: play,
      widgets: {
        ...hud.widgets!,
        pp: {
          current: 20 + Math.max(0, time) / 30,
          fc: 400,
          ss: 450,
          fcNow: 20 + Math.max(0, time) / 20,
        },
        board: () => ({ rows: rowsAt(time), liveRank: 1 }),
      },
    },
  }));
}

// ---- the element ----------------------------------------------------------------------------

const media = new AssetMedia({
  fetch: async (key) => (key === pictureKey(AVATAR) ? solidPng(2, 1, [255, 0, 0, 255]) : null),
  still: async () => picture('avatar', 200, 100),
  animation: async () => {
    throw new Error('no animations here');
  },
} satisfies PictureDecoder);

const source = { manifest: manifest(), sha256: null } as const;

function make(): HudElement {
  const element = new PackElement({
    pack: source,
    options: { first: 'frame', second: 'plain' },
    theme: CLASSIC_THEME,
    hitWindows: WINDOWS,
    media,
    background: () => null,
  });
  element.setVisible(true);
  element.layout(FULL_HD);
  return element;
}

describe('a style pack that uses everything', () => {
  const stable = frames('stable');
  const lazer = frames('lazer');

  beforeAll(async () => {
    // The pictures of a pack with no archive are made here, with a nine-slice border on one.
    await preparePacks([source]);
    const { images } = packResources(source);
    images.set('frame', { texture: picture('frame', 40, 40), slice: [4, 4, 4, 4] });
    images.set('plain', { texture: picture('plain', 40, 20), slice: null });
    await media.use(pictureKey(AVATAR)).loaded;
  });
  afterAll(() => packResources(source).retire(true));

  it('is a valid pack', () => {
    const result = validateStylePack(JSON.parse(JSON.stringify(manifest())), [
      'images/frame.png',
      'images/plain.png',
    ]);
    expect(result.ok ? [] : result.errors).toEqual([]);
  });

  it('draws what it is made of, and the board changes over the play', () => {
    const part = make();
    const frame = stable[Math.floor(stable.length * 0.6)]!;
    update(part, frame);
    const drawn = shownText(part);
    for (const kind of ['Graphics', 'Sprite', '_NineSliceSprite', 'Text']) {
      expect(drawn, kind).toContain(`"kind":"${kind}"`);
    }
    // The rows with a picture, and the wrapped text on more than one line.
    expect(drawn).toContain('"texture":["avatar"');
    expect(drawn).toContain('Wrapped text');
    expect(drawn).toContain('"blendMode":"add"');
    const shownAt = new Set<string>();
    for (const at of [0, 60, 120, 180, stable.length - 1]) {
      update(part, stable[at]!);
      shownAt.add(shownText(part));
    }
    part.destroy();
    expect(shownAt.size).toBe(5);
  });

  it.each([
    ['stable', stable],
    ['lazer', lazer],
  ] as const)(
    'shows the same after a fresh update as after the frames before it (%s)',
    (_, list) => {
      const failures: string[] = [];
      for (const at of [...checkpoints(list.length), 1, 7, 61, 120, 199]) {
        const found = differencesAt(make, list, at);
        if (found.length > 0)
          failures.push(`at ${list[at]!.time} ms: differs after ${found.join(', ')}`);
      }
      expect(failures).toEqual([]);
    },
  );
});
