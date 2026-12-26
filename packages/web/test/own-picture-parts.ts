/**
 * What the tests of a clip's own pictures draw: a picture or an animation of the library, the state
 * of a frame, the look of an element that shows it, and a card that does.
 */
import {
  BUILTIN_STYLES,
  CLASSIC_THEME,
  NO_KEYS,
  defaultOptions,
  validateStylePack,
} from '@ord/core';
import type { FramedPicture, SceneData, WidgetFrame, WidgetSources } from '@ord/core';
import type { OwnValues, StyledLook } from '@ord/core/edit';
import { Sprite, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import { makeGif, solidPng } from '../../../test-support/images.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { computeLayout } from '../src/render/layout.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { Picture, PictureDecoder } from '../src/render/media/asset-media.ts';
import { pictureKey } from '../src/render/media/pictures.ts';
import { preparePacks } from '../src/render/pack/pack-resources.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { ScenePackView } from '../src/scenes/scene-pack-view.ts';
import type { ScenePackSource } from '../src/scenes/scene-pack-view.ts';

/** A still picture, an animation of three frames of 100 ms, and one that plays them once; the website's is an animation too. */
export const STILL = 'c'.repeat(64);
export const GIF = 'd'.repeat(64);
export const ONCE = 'e'.repeat(64);
export const WEBSITE = 'f'.repeat(64);
const RED = [255, 0, 0, 255] as const;
const animation = (loops: number | null): Uint8Array =>
  makeGif(
    4,
    2,
    [RED, RED, RED, RED],
    [0, 1, 2].map((colour) => ({ pixels: () => colour, delayMs: 100 })),
    loops,
  );
const FILES = new Map([
  [STILL, solidPng(4, 2, RED)],
  [GIF, animation(0)],
  [ONCE, animation(null)],
  [pictureKey(WEBSITE), animation(0)],
]);

export const framed = (x: number, file = STILL): FramedPicture => ({
  asset: { sha256: file, type: file === STILL ? 'png' : 'gif', name: 'mine' },
  frame: { x, y: 0, scale: 2 },
});

/** The width of every picture of `fakeMedia`, which nothing else drawn has, plus its frame. */
const WIDTH = 400;

/** The bytes of a decoded frame of the animations of `fakeMedia`. */
export const FRAME_BYTES = 4 * 2 * 4;

/** `budget`: the bytes of decoded frames it keeps (the window's share when not given). */
export function fakeMedia(budget?: () => number): { media: AssetMedia; fetched: string[] } {
  const fetched: string[] = [];
  const texture = (frame: number): Texture => {
    const made = new Texture();
    Object.defineProperty(made, 'width', { value: WIDTH + frame });
    Object.defineProperty(made, 'height', { value: 200 });
    return made;
  };
  const decoder: PictureDecoder = {
    fetch: async (key) => {
      fetched.push(key);
      return FILES.get(key) ?? null;
    },
    still: async () => texture(0),
    animation: async (_bytes, info) => ({
      count: info.frames,
      frame: async (index) => texture(index),
      close: () => {},
    }),
  };
  const media = budget === undefined ? new AssetMedia(decoder) : new AssetMedia(decoder, budget);
  return { media, fetched };
}

function shownPicture(root: Container): Sprite | null {
  if (!root.visible) return null;
  if (root instanceof Sprite && root.texture.width >= WIDTH && root.texture.width < WIDTH + 3) {
    return root;
  }
  for (const child of root.children) {
    const found = shownPicture(child as Container);
    if (found !== null) return found;
  }
  return null;
}

/** Where the picture is drawn, in its frame; null while it is not. */
export function pictureAt(root: Container): string | null {
  const sprite = shownPicture(root);
  return sprite === null ? null : [sprite.x, sprite.y, sprite.scale.x].join();
}

/** The frame of the animation drawn; null while none is. */
export function frameShown(root: Container): number | null {
  const sprite = shownPicture(root);
  return sprite === null ? null : sprite.texture.width - WIDTH;
}

export const TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
} as unknown as SkinTextures;
export const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };
export const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };

const SOURCES = {
  client: 'stable',
  mods: [],
  clockRate: 1,
  introStart: 0,
  bpm: [],
  difficulty: null,
  performance: null,
  boards: () => ({ scores: [], order: 'pp' }),
  player: null,
  playerName: 'Sample Player',
  avatars: [],
  markedFailTime: null,
  sliderBreakTimes: [],
} as unknown as WidgetSources;

/** A leaderboard of a rival's row, with what the query typed for it, and the play's. */
const board: WidgetFrame['board'] = (query) => {
  const typed = query.rows?.edits['s:1'];
  const values = {
    pp: 100,
    score: 1000,
    total: 1000,
    accuracy: 0.98,
    maxCombo: 10,
    misses: 0,
    mods: [],
    grade: 'A' as const,
  };
  return {
    liveRank: 2,
    rows: [
      {
        ...values,
        id: 's:1',
        rank: 1,
        userId: 100,
        username: 'Fake Rival A',
        live: false,
        ...(typed === undefined ? {} : { typed: { name: false, avatar: typed.avatar } }),
      },
      { ...values, rank: 2, userId: 200, username: 'Sample Player', live: true },
    ],
  };
};

export const STATE = {
  score: 0,
  combo: 12,
  accuracy: 1,
  client: 'lazer',
  health: 1,
  showSkip: false,
  countdown: null,
  songProgress: null,
  keys: { ...NO_KEYS, labels: ['K1', 'K2'], down: [false, false], counts: [0, 0] },
  hitError: { unstableRate: null, marks: [], average: 0 },
  judgements: { count300: 0, count100: 0, count50: 0, countMiss: 0 },
  widgets: {
    time: 500,
    progress: { fraction: 0.5, elapsedMs: 500, totalMs: 1000, intro: false },
    bpm: null,
    stars: null,
    pp: { current: null, fc: null, ss: null, fcNow: null },
    health: 1,
    grade: 'A',
    strainPosition: null,
    board,
  },
  widgetSources: SOURCES,
} as unknown as HudState;

export const lookOf = (styleId: string, own: OwnValues): StyledLook => {
  const style = BUILTIN_STYLES.get(styleId)!;
  return {
    type: style.type,
    styleId,
    options: defaultOptions(style.options),
    theme: CLASSIC_THEME,
    ...own,
  } as StyledLook;
};

/** A results card that draws the player's picture `source` out of `data`. */
async function cardWith(
  media: AssetMedia,
  source: 'player.cover' | 'player.avatar',
  data: SceneData,
  avatar: Picture | null = null,
): Promise<ScenePackView> {
  const text = JSON.stringify(scenePackManifest('results', { cover: true }));
  const result = validateStylePack(JSON.parse(text.replace('player.cover', source)), [], {
    allowBuiltin: false,
  });
  if (!result.ok) throw new Error('The pack is not valid.');
  const pack = { manifest: result.pack.manifest, sha256: null } as ScenePackSource;
  await preparePacks([pack]);
  const view = new ScenePackView({
    pack,
    options: { bar: true, colour: '#ff5050', size: 96 },
    theme: CLASSIC_THEME,
    data,
    images: { avatar, background: null },
    media,
  });
  view.layout({ width: 1920, height: 1080 });
  return view;
}

/** A results card that draws the player's cover, with the cover `cover`. */
export function cardWithCover(media: AssetMedia, cover: FramedPicture): Promise<ScenePackView> {
  const sample = sampleSceneData({ online: true, failed: false });
  return cardWith(media, 'player.cover', {
    ...sample,
    player: { ...sample.player, overrides: { name: 'Someone', cover } },
  });
}

/** A results card that draws the website's picture of the player, their `WEBSITE` animation. */
export async function cardWithWebsite(
  media: AssetMedia,
  field: 'avatar' | 'cover',
): Promise<ScenePackView> {
  const coverUrl = 'https://assets.ppy.sh/user-profile-covers/1/moving.gif';
  const sample = sampleSceneData({ online: true, failed: false });
  const online = { ...sample.player.online!, coverUrl };
  const data = {
    ...sample,
    player: { ...sample.player, online },
    pictures: { [coverUrl]: WEBSITE },
  };
  if (field === 'cover') return cardWith(media, 'player.cover', data);
  const avatar = media.use(pictureKey(WEBSITE));
  await avatar.loaded;
  return cardWith(media, 'player.avatar', data, avatar);
}
