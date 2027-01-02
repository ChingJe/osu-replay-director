import type { ElementClipType } from '@ord/core/edit';
/**
 * The players' profile pictures in the style packs: the leaderboard's rows (`leaderboard.avatar`),
 * the player info and the map info bar draw the picture the widgets' sources hold for a player,
 * from the window's media, in place of the stand-in (the initial on a tone), which stays for the
 * players without one; the pictures are let go of with the element.
 */
import { NO_KEYS } from '@ord/core';
import { Sprite, Text, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, CLASSIC_THEME, defaultOptions, defaultSkinIni } from '@ord/core';
import type { LeaderboardRow, OsuUser, WidgetFrame, WidgetSources } from '@ord/core';
import type { ElementLook } from '@ord/core/edit';
import { solidPng } from '../../../test-support/images.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import type { HudElement } from '../src/render/hud/element.ts';
import { resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import { computeLayout } from '../src/render/layout.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { PictureDecoder } from '../src/render/media/asset-media.ts';
import { pictureKey } from '../src/render/media/pictures.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { nextTurn, quietFor, until } from '../../../test-support/timing.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

// The shapes of the packs are drawn smooth on canvases that only write down what they are asked.
useRecordingCanvases();

fakeTextMeasuring();

const PLAYER = 7;
const RIVAL = 100;
const OTHER = 101;
const PLAYER_PICTURE = 'a'.repeat(64);
const RIVAL_PICTURE = 'b'.repeat(64);

/** Media whose profile pictures are those of the player, the rival and `more` (as 2×1 pictures), and none else. */
function fakeMedia(more: readonly string[] = []): { media: AssetMedia; fetched: string[] } {
  const fetched: string[] = [];
  const known = new Set(
    [PLAYER_PICTURE, RIVAL_PICTURE, ...more].map((sha256) => pictureKey(sha256)),
  );
  const decoder: PictureDecoder = {
    fetch: async (key) => {
      fetched.push(key);
      return known.has(key) ? solidPng(2, 1, [255, 0, 0, 255]) : null;
    },
    still: async () => {
      const texture = new Texture();
      Object.defineProperty(texture, 'width', { value: 200 });
      Object.defineProperty(texture, 'height', { value: 100 });
      return texture;
    },
    animation: async () => {
      throw new Error('no animations here');
    },
  };
  return { media: new AssetMedia(decoder), fetched };
}

const SOURCES = {
  client: 'stable',
  mods: [],
  clockRate: 1,
  firstObjectTime: 0,
  lastObjectEnd: 1000,
  introStart: 0,
  bpm: [],
  difficulty: null,
  performance: null,
  boards: () => ({ scores: [], order: 'pp' }),
  player: { userId: PLAYER, username: 'Sample Player', countryCode: null } as OsuUser,
  playerName: 'Sample Player',
  avatars: [
    { userId: PLAYER, sha256: PLAYER_PICTURE },
    { userId: RIVAL, sha256: RIVAL_PICTURE },
  ],
  markedFailTime: null,
  sliderBreakTimes: [],
} satisfies WidgetSources;

function row(rank: number, userId: number, username: string, live = false): LeaderboardRow {
  const values = {
    pp: 100,
    score: 1000,
    total: 1000,
    accuracy: 0.98,
    maxCombo: 10,
    misses: 0,
    mods: [],
  };
  // Graded A: no letter the initials could be taken for.
  return { rank, userId, username, ...values, grade: 'A', live };
}

const FRAME: WidgetFrame = {
  time: 500,
  progress: { fraction: 0.5, elapsedMs: 500, totalMs: 1000, intro: false },
  bpm: null,
  stars: null,
  pp: { current: 100, fc: 100, ss: 100, fcNow: 100 },
  health: 1,
  grade: 'A',
  strainPosition: 0.5,
  board: () => ({
    rows: [
      row(1, RIVAL, 'Fake Rival A'),
      row(2, OTHER, 'Fake Rival B'),
      row(3, PLAYER, 'Sample Player', true),
    ],
    liveRank: 3,
  }),
};

const STATE: HudState = {
  score: 1000,
  combo: 10,
  accuracy: 0.98,
  client: 'lazer',
  health: 1,
  showSkip: false,
  countdown: null,
  songProgress: null,
  keys: { ...NO_KEYS, labels: ['K1', 'K2'], down: [false, false], counts: [0, 0] },
  hitError: { unstableRate: null, marks: [], average: 0 },
  judgements: { count300: 0, count100: 0, count50: 0, countMiss: 0 },
  widgets: FRAME,
  widgetSources: SOURCES,
};

/** A look in the style `styleId`, with its default options. */
function element(styleId: string, options: Record<string, boolean> = {}): ElementLook {
  const style = BUILTIN_STYLES.get(styleId)!;
  return {
    type: style.type as ElementClipType,
    styleId,
    options: { ...defaultOptions(style.options), ...options },
    theme: CLASSIC_THEME,
  };
}

function made(
  styleId: string,
  media: AssetMedia,
  options: Record<string, boolean> = {},
): HudElement {
  const resolved = resolveHudStyle(element(styleId, options), 'horizontal');
  if (!('style' in resolved) || resolved.style.placement !== 'box') throw new Error(styleId);
  const textures = { image: () => null, animation: () => [], font: () => new Map() };
  const part = resolved.style.create(
    {
      skin: { textures: textures as unknown as SkinTextures, ini: defaultSkinIni() },
      hitWindows: { hit300: 30, hit100: 70, hit50: 110, missAfter: 120 },
      theme: CLASSIC_THEME,
      colours: { accent: 0, judgement: { 300: 0, 100: 0, 50: 0, miss: 0 } },
      media,
      background: () => null,
    },
    resolved.options,
    resolved.style.defaultBox,
  );
  part.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
  return part;
}

/** Whether `node` and every parent of it up to `root` show. */
function shown(node: Container, root: Container): boolean {
  for (let at: Container | null = node; at !== null && at !== root.parent; at = at.parent) {
    if (!at.visible) return false;
  }
  return true;
}

function all(node: Container): Container[] {
  return [node, ...node.children.flatMap((child) => all(child as Container))];
}

/** The pictures drawn (shown sprites with a texture, but not the pictures of shapes). */
function pictures(root: Container): Sprite[] {
  return all(root).filter(
    (node): node is Sprite =>
      node instanceof Sprite &&
      node.label !== 'shape' &&
      node.texture !== Texture.EMPTY &&
      shown(node, root),
  );
}

/** The texts drawn. */
function texts(root: Container): string[] {
  return all(root)
    .filter((node): node is Text => node instanceof Text && shown(node, root))
    .map((text) => text.text);
}

/** Lets the media's loading run. */
async function loaded(): Promise<void> {
  for (let i = 0; i < 10; i++) await nextTurn();
}

describe('the profile pictures of the widgets', () => {
  it('replace the stand-in of each player who has one on the leaderboard', async () => {
    const { media, fetched } = fakeMedia();
    const board = made('builtin:leaderboard.avatar', media);
    // A pack draws once its resources are loaded, and asks for a picture when it draws it.
    board.update(STATE, 500);
    await loaded();
    board.update(STATE, 500);
    await loaded();
    board.update(STATE, 500);
    expect(pictures(board.display)).toHaveLength(2);
    // The rival without a picture keeps their initial; the two with one show the picture.
    const initials = texts(board.display).filter((text) => text.length === 1 && text !== 'A');
    expect(initials).toEqual(['F']);
    expect(fetched.sort()).toEqual([pictureKey(PLAYER_PICTURE), pictureKey(RIVAL_PICTURE)].sort());
    board.destroy();
  });

  it('are shown again when the sources change, and not drawn without a leaderboard', async () => {
    const { media } = fakeMedia();
    const board = made('builtin:leaderboard.avatar', media);
    for (let i = 0; i < 3; i++) {
      board.update(STATE, 500);
      await loaded();
    }
    board.update(STATE, 500);
    expect(pictures(board.display)).toHaveLength(2);
    const noBoard = { ...STATE, widgets: { ...FRAME, board: () => null } };
    board.update({ ...noBoard, widgetSources: { ...SOURCES, boards: () => null } }, 500);
    expect(pictures(board.display)).toHaveLength(0);
    board.update(STATE, 500);
    expect(pictures(board.display)).toHaveLength(2);
    board.destroy();
  });

  it('are all loaded once the list is known, for rows not drawn yet and while hidden', async () => {
    const lateRow = 'c'.repeat(64);
    const { media, fetched } = fakeMedia([lateRow]);
    const listed = { ...SOURCES, avatars: [...SOURCES.avatars, { userId: 300, sha256: lateRow }] };
    const board = made('builtin:leaderboard.avatar', media);
    board.setVisible(false);
    board.update({ ...STATE, widgetSources: listed }, 500);
    // No row of the frame shows player 300, and the element is hidden: still asked for.
    expect(fetched.sort()).toEqual(
      [PLAYER_PICTURE, RIVAL_PICTURE, lateRow].map((sha256) => pictureKey(sha256)).sort(),
    );
    await until(() => media.peek(pictureKey(lateRow))?.status === 'ready', {
      what: 'the picture of a row not drawn',
    });
    // The same list is not asked for again.
    board.update({ ...STATE, widgetSources: listed }, 600);
    expect(fetched).toHaveLength(3);
    board.destroy();
  });

  it('let go of the pictures of a list that another replaces', async () => {
    const lateRow = 'c'.repeat(64);
    const { media } = fakeMedia([lateRow]);
    const board = made('builtin:leaderboard.avatar', media);
    board.update(STATE, 500);
    expect(media.peek(pictureKey(RIVAL_PICTURE))).toBeDefined();
    const replaced = { ...SOURCES, avatars: [{ userId: 300, sha256: lateRow }] };
    board.update({ ...STATE, widgetSources: replaced }, 500);
    expect(media.peek(pictureKey(RIVAL_PICTURE))).toBeUndefined();
    expect(media.peek(pictureKey(PLAYER_PICTURE))).toBeUndefined();
    expect(media.peek(pictureKey(lateRow))).toBeDefined();
    board.destroy();
    expect(media.peek(pictureKey(lateRow))).toBeUndefined();
  });

  it('are not loaded for the rows by an element that draws no rows', async () => {
    const { media, fetched } = fakeMedia();
    const part = made('builtin:playerInfo.classic', media);
    // A pack draws once its resources are loaded: the player's own picture, which it draws, is
    // asked for then.
    await until(() => {
      part.update(STATE, 500);
      return fetched.length > 0;
    });
    await quietFor(50);
    part.update(STATE, 500);
    expect(fetched).toEqual([pictureKey(PLAYER_PICTURE)]);
    part.destroy();
  });

  it('are not loaded for rows that the style does not draw a picture in, or that are switched off', async () => {
    const lateRow = 'c'.repeat(64);
    const listed = { ...SOURCES, avatars: [...SOURCES.avatars, { userId: 300, sha256: lateRow }] };
    const drawing = [
      // The style draws no picture in its rows at all.
      ['builtin:leaderboard.classic', {}],
      // The style has a picture option and it is off.
      ['builtin:leaderboard.avatar', { avatar: false }],
    ] as const;
    for (const [styleId, options] of drawing) {
      const { media, fetched } = fakeMedia([lateRow]);
      const board = made(styleId, media, options);
      board.update({ ...STATE, widgetSources: listed }, 500);
      await quietFor(50);
      board.update({ ...STATE, widgetSources: listed }, 500);
      expect(fetched, styleId).toEqual([]);
      board.destroy();
    }
  });

  it('show the player’s picture in the player info and the map info bar', async () => {
    const { media } = fakeMedia();
    for (const styleId of ['builtin:playerInfo.classic', 'builtin:mapInfo.broadcast']) {
      const part = made(styleId, media);
      // A pack draws once its resources are loaded, and asks for a picture when it draws it.
      part.update(STATE, 500);
      await loaded();
      part.update(STATE, 500);
      await loaded();
      part.update(STATE, 500);
      expect(pictures(part.display), styleId).toHaveLength(1);
      expect(texts(part.display), styleId).not.toContain('S');
      // Without the API: the initial.
      part.update({ ...STATE, widgetSources: { ...SOURCES, avatars: [] } }, 500);
      expect(pictures(part.display), styleId).toHaveLength(0);
      expect(texts(part.display), styleId).toContain('S');
      part.destroy();
    }
  });
});
