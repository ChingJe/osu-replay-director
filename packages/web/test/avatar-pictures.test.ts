/**
 * The players' profile pictures in the widgets: the leaderboard's rows (`leaderboard.avatar`),
 * the player info and the map info bar draw the picture the widgets' sources hold for a player,
 * from the window's media, in place of the stand-in (the initial on a tone), which stays for the
 * players without one; the pictures are held while the sources are the same, and let go of with
 * the widget.
 */
import { NO_KEYS } from '@ord/core';
import { Sprite, Text, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  applyBuiltinLayoutPreset,
  defaultLayout,
  defaultOptions,
  defaultSkinIni,
} from '@ord/core';
import type { LeaderboardRow, OsuUser, PlacedElement, WidgetFrame, WidgetSources } from '@ord/core';
import { solidPng } from '../../../test-support/images.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { AvatarPictures, AvatarSprite } from '../src/render/hud/avatar-picture.ts';
import type { HudElement } from '../src/render/hud/element.ts';
import { resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import { computeLayout } from '../src/render/layout.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { PictureDecoder } from '../src/render/media/asset-media.ts';
import { avatarPictureKey } from '../src/render/media/avatars.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { sleep } from '../../../test-support/timing.ts';

fakeTextMeasuring();

const PLAYER = 7;
const RIVAL = 100;
const OTHER = 101;
const PLAYER_PICTURE = 'a'.repeat(64);
const RIVAL_PICTURE = 'b'.repeat(64);

/** Media whose profile pictures are the ones named here (as 2×1 pictures), and none else. */
function fakeMedia(): { media: AssetMedia; fetched: string[] } {
  const fetched: string[] = [];
  const known = new Set([avatarPictureKey(PLAYER_PICTURE), avatarPictureKey(RIVAL_PICTURE)]);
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
  leaderboard: { scores: [], order: 'pp' },
  player: { userId: PLAYER, username: 'Sample Player', countryCode: null } as OsuUser,
  playerName: 'Sample Player',
  avatars: [
    { userId: PLAYER, sha256: PLAYER_PICTURE },
    { userId: RIVAL, sha256: RIVAL_PICTURE },
  ],
  markedFailTime: null,
} satisfies WidgetSources;

function row(rank: number, userId: number, username: string, live = false): LeaderboardRow {
  const values = { pp: 100, score: 1000, accuracy: 0.98, maxCombo: 10, misses: 0, mods: [] };
  // Graded A: no letter the initials could be taken for.
  return { rank, userId, username, ...values, grade: 'A', live };
}

const FRAME: WidgetFrame = {
  time: 500,
  progress: { fraction: 0.5, elapsedMs: 500, totalMs: 1000, intro: false },
  bpm: null,
  stars: null,
  pp: { current: 100, fc: 100, ss: 100 },
  health: 1,
  grade: 'A',
  strainPosition: 0.5,
  leaderboard: {
    rows: [
      row(1, RIVAL, 'Fake Rival A'),
      row(2, OTHER, 'Fake Rival B'),
      row(3, PLAYER, 'Sample Player', true),
    ],
    liveRank: 3,
  },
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

/** An element in the style `styleId`, with its default options, where the presets put it. */
function element(styleId: string): PlacedElement {
  const placed = [
    ...BUILTIN_LAYOUT_PRESETS.flatMap(
      (preset) => applyBuiltinLayoutPreset(preset, BUILTIN_STYLES).layout.elements,
    ),
    ...defaultLayout().elements,
  ].find((candidate) => candidate.styleId === styleId);
  if (placed === undefined) throw new Error(styleId);
  return { ...placed, options: defaultOptions(BUILTIN_STYLES.get(styleId)!.options) };
}

function made(styleId: string, media: AssetMedia): HudElement {
  const resolved = resolveHudStyle(element(styleId));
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

/** The pictures drawn (shown sprites with a texture). */
function pictures(root: Container): Sprite[] {
  return all(root).filter(
    (node): node is Sprite =>
      node instanceof Sprite && node.texture !== Texture.EMPTY && shown(node, root),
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
  for (let i = 0; i < 10; i++) await sleep(0);
}

describe('the profile pictures of the widgets', () => {
  it('replace the stand-in of each player who has one on the leaderboard', async () => {
    const { media, fetched } = fakeMedia();
    const board = made('builtin:leaderboard.avatar', media);
    board.update(STATE, 500);
    // While loading: the stand-ins and their initials.
    expect(pictures(board.display)).toHaveLength(0);
    expect(texts(board.display)).toEqual(expect.arrayContaining(['F', 'S']));
    await loaded();
    board.update(STATE, 500);
    expect(pictures(board.display)).toHaveLength(2);
    // The rival without a picture keeps their stand-in: one initial is left, theirs.
    const initials = texts(board.display).filter((text) => text.length === 1 && text !== 'A');
    expect(initials).toEqual(['F']);
    expect(fetched.sort()).toEqual(
      [avatarPictureKey(PLAYER_PICTURE), avatarPictureKey(RIVAL_PICTURE)].sort(),
    );
    board.destroy();
  });

  it('are let go of when the next play has no leaderboard', async () => {
    const { media, fetched } = fakeMedia();
    const board = made('builtin:leaderboard.avatar', media);
    board.update(STATE, 500);
    await loaded();
    board.update(STATE, 500);
    expect(pictures(board.display)).toHaveLength(2);
    const before = fetched.length;
    const noBoard = { ...STATE, widgets: { ...FRAME, leaderboard: null } };
    board.update({ ...noBoard, widgetSources: { ...SOURCES, leaderboard: null } }, 500);
    // Forgotten by the media: asked for again, each is read again.
    media.release(media.use(avatarPictureKey(PLAYER_PICTURE)));
    expect(fetched.length).toBe(before + 1);
    board.destroy();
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

  it('are held while the sources are the same, and let go of after', async () => {
    const { media, fetched } = fakeMedia();
    const held = new AvatarPictures(media);
    expect(held.textureOf(STATE, PLAYER, 0)).toBeNull();
    await loaded();
    const texture = held.textureOf(STATE, PLAYER, 0);
    expect(texture).not.toBeNull();
    expect(held.textureOf(STATE, OTHER, 0)).toBeNull();
    expect(held.textureOf(STATE, null, 0)).toBeNull();
    // Other sources (another play): the pictures held are let go of, and read again.
    const other = { ...STATE, widgetSources: { ...SOURCES } };
    expect(held.textureOf(other, PLAYER, 0)).toBeNull();
    held.release();
    expect(fetched).toEqual([avatarPictureKey(PLAYER_PICTURE), avatarPictureKey(PLAYER_PICTURE)]);
  });

  it('fill their square, cut to the middle of a picture that is not square', () => {
    const sprite = new AvatarSprite(50, 'circle');
    expect(sprite.show(null)).toBe(false);
    expect(sprite.display.visible).toBe(false);
    const wide = new Texture();
    Object.defineProperty(wide, 'width', { value: 200 });
    Object.defineProperty(wide, 'height', { value: 100 });
    expect(sprite.show(wide)).toBe(true);
    const [picture] = sprite.display.children as Sprite[];
    expect(picture!.scale.x).toBe(0.5);
    expect(picture!.position.x).toBe(-25);
    expect(picture!.position.y).toBe(0);
  });
});
