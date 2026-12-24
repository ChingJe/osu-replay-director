/**
 * Dragging a picture of the user's in its frame: the parts and the cards that show it follow at the
 * next draw, and nothing is made or loaded again. Clips of one picture framed otherwise share a
 * part, and each is drawn with its own framing.
 */
import {
  BUILTIN_STYLES,
  NO_KEYS,
  defaultOptions,
  defaultSkinIni,
  validateStylePack,
} from '@ord/core';
import { CLASSIC_THEME } from '@ord/core';
import type { FramedPicture, SceneData, WidgetFrame, WidgetSources } from '@ord/core';
import { lookKey } from '@ord/core/edit';
import type { OwnValues, StyledLook } from '@ord/core/edit';
import { Sprite, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { solidPng } from '../../../test-support/images.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { until } from '../../../test-support/timing.ts';
import { ElementLayers } from '../src/render/hud/element-layers.ts';
import { Hud } from '../src/render/hud/hud.ts';
import { computeLayout } from '../src/render/layout.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import { preparePacks } from '../src/render/pack/pack-resources.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { ElementShown, HudState } from '../src/render/types.ts';
import { ScenePackView } from '../src/scenes/scene-pack-view.ts';
import type { ScenePackSource } from '../src/scenes/scene-pack-view.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

useRecordingCanvases();
fakeTextMeasuring();

const FILE = 'c'.repeat(64);
const framed = (x: number): FramedPicture => ({
  asset: { sha256: FILE, type: 'png', name: 'mine.png' },
  frame: { x, y: 0, scale: 2 },
});

function fakeMedia(): { media: AssetMedia; fetched: string[]; ready(): boolean } {
  const fetched: string[] = [];
  const media = new AssetMedia({
    fetch: async (key) => {
      fetched.push(key);
      return solidPng(4, 2, [255, 0, 0, 255]);
    },
    still: async () => {
      const texture = new Texture();
      Object.defineProperty(texture, 'width', { value: 400 });
      Object.defineProperty(texture, 'height', { value: 200 });
      return texture;
    },
    animation: async () => {
      throw new Error('no animations here');
    },
  });
  return { media, fetched, ready: () => media.peek(FILE)?.status === 'ready' };
}

/** Where the picture (the only 400-pixel texture) is drawn, in its frame; null while it is not. */
function pictureAt(root: Container): string | null {
  const found: Sprite[] = [];
  const walk = (node: Container): void => {
    if (!node.visible) return;
    if (node instanceof Sprite && node.texture.width === 400) found.push(node);
    for (const child of node.children) walk(child as Container);
  };
  walk(root);
  const [sprite] = found;
  return sprite === undefined ? null : [sprite.x, sprite.y, sprite.scale.x].join();
}

const TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
} as unknown as SkinTextures;
const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };
const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };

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

const STATE = {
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

const cases: Record<string, { styleId: string; own: (x: number) => OwnValues }> = {
  'the player’s own avatar': {
    styleId: 'builtin:playerInfo.classic',
    own: (x) => ({ player: { avatar: framed(x) } }),
  },
  'the picture typed for a leaderboard row': {
    styleId: 'builtin:leaderboard.avatar',
    own: (x) => ({ rows: { edits: { 's:1': { avatar: framed(x) } }, added: [] } }),
  },
};

const lookOf = (styleId: string, own: OwnValues): StyledLook => {
  const style = BUILTIN_STYLES.get(styleId)!;
  return {
    type: style.type,
    styleId,
    options: defaultOptions(style.options),
    theme: CLASSIC_THEME,
    ...own,
  } as StyledLook;
};

describe.each(Object.entries(cases))('%s, framed otherwise', (_name, { styleId, own }) => {
  const look = lookOf(styleId, own(0));
  const key = lookKey(look);

  it('moves in the part of an export and the preview, which is not made again', async () => {
    const { media, fetched, ready } = fakeMedia();
    const layers = new ElementLayers(TEXTURES, defaultSkinIni(), WINDOWS, {
      looks: [{ ...look, key } as never],
      media,
    });
    layers.layout(FULL_HD);
    const at = (x: number): string | null =>
      pictureAt(layers.show(key, null, 'auto', STATE, 500, null, 'clip', own(x)).front);
    await until(() => at(0) !== null && ready(), { what: 'the picture' });
    const centred = at(0);
    const left = at(-1);
    const right = at(1);
    expect(new Set([centred, left, right]).size).toBe(3);
    expect(left).not.toBeNull();
    expect(right).not.toBeNull();
    // Another clip of the look was drawn in between: each keeps its own framing.
    expect(at(-1)).toBe(left);
    expect(fetched).toEqual([FILE]);
    layers.destroy();
  });

  it('moves in the player’s HUD, which keeps its parts', async () => {
    const { media, fetched } = fakeMedia();
    let x = 0;
    const videoLook = () => ({
      looks: [{ ...lookOf(styleId, own(x)), key: `${key}@0`, look: key, track: 0 } as never],
      media,
      shown: () =>
        new Map([
          [
            'clip',
            {
              look: key,
              own: own(x),
              track: 0,
              anchor: 'auto',
              placement: {
                rect: null,
                position: [0, 0],
                scale: 1,
                rotation: 0,
                opacity: 1,
                crop: { left: 0, right: 0, top: 0, bottom: 0 },
              },
              opacity: 1,
              clock: null,
            } as unknown as ElementShown,
          ],
        ]),
    });
    const hud = new Hud(TEXTURES, defaultSkinIni(), WINDOWS, videoLook());
    hud.layout(FULL_HD);
    const shown = (): string | null => {
      hud.update(STATE, 500, 500);
      return pictureAt(hud.stack.under) ?? pictureAt(hud.stack.over);
    };
    await until(() => shown() !== null, { what: 'the picture' });
    const centred = shown();
    x = -1;
    expect(hud.retarget(videoLook())).toBe(true);
    expect(shown()).not.toBe(centred);
    expect(fetched).toEqual([FILE]);
    hud.destroy();
  });
});

describe('the cover of a card, framed otherwise', () => {
  it('moves in the view, which is not made again', async () => {
    const result = validateStylePack(
      JSON.parse(JSON.stringify(scenePackManifest('results', { cover: true }))),
      [],
      { allowBuiltin: false },
    );
    if (!result.ok) throw new Error('The pack is not valid.');
    const pack = { manifest: result.pack.manifest, sha256: null } as ScenePackSource;
    await preparePacks([pack]);
    const { media, fetched } = fakeMedia();
    const sample = sampleSceneData({ online: true, failed: false });
    const data: SceneData = {
      ...sample,
      player: { ...sample.player, overrides: { name: 'Someone', cover: framed(0) } },
    };
    const view = new ScenePackView({
      pack,
      options: { bar: true, colour: '#ff5050', size: 96 },
      theme: CLASSIC_THEME,
      data,
      images: { avatar: null, background: null },
      media,
    });
    view.layout({ width: 1920, height: 1080 });
    await view.loadPictures();
    const at = (x: number): string | null => {
      view.update(1500, 4000, {
        live: null,
        finalTag: false,
        own: { player: { name: 'Someone', cover: framed(x) } },
      });
      return pictureAt(view.display);
    };
    // Loaded before it is first drawn.
    const centred = at(0);
    expect(centred).not.toBeNull();
    const left = at(-1);
    expect(left).not.toBe(centred);
    expect(at(1)).not.toBe(left);
    expect(at(-1)).toBe(left);
    expect(fetched).toEqual([FILE]);
    view.destroy();
  });
});

describe('the pictures in use while what draws them is made again', () => {
  it('stay loaded until they are let go of', async () => {
    const { media, fetched, ready } = fakeMedia();
    const picture = media.use(FILE);
    await until(ready, { what: 'the picture' });
    const letGo = media.keepPictures();
    media.release(picture);
    const again = media.use(FILE);
    expect(again).toBe(picture);
    letGo();
    letGo();
    expect(media.peek(FILE)).toBe(picture);
    media.release(again);
    expect(media.peek(FILE)).toBeUndefined();
    expect(fetched).toEqual([FILE]);
  });
});
