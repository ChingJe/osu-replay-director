/**
 * The elements the user adds: their text with tokens, their pictures (still and animated, the
 * frame chosen by the element's time whatever the order frames are drawn in), and how the HUD
 * lays them out in their boxes.
 */
import { NO_KEYS } from '@ord/core';
import { Sprite, Text, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { CLASSIC_THEME, defaultLayout, defaultSkinIni } from '@ord/core';
import type { ImageInfo, PlacedElement } from '@ord/core';
import { makeGif, solidPng } from '../../../test-support/images.ts';
import { elementTime } from '../src/render/hud/custom-picture.ts';
import { CustomText, liveTextValues } from '../src/render/hud/custom-text.ts';
import { Hud } from '../src/render/hud/hud.ts';
import { computeLayout } from '../src/render/layout.ts';
import { AssetMedia, MissingPicture } from '../src/render/media/asset-media.ts';
import type { PictureDecoder } from '../src/render/media/asset-media.ts';
import { avatarPictureKey, mediaPictureUrl } from '../src/render/media/avatars.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { sleep } from '../../../test-support/timing.ts';

const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };
const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };
const NO_TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
} as unknown as SkinTextures;
const PALETTE = [
  [0, 0, 0, 255],
  [255, 0, 0, 255],
  [0, 255, 0, 255],
  [0, 0, 255, 255],
] as const;

const STILL = solidPng(40, 20, [255, 255, 255, 255]);
/** Three frames of 100, 50 and 250 ms, for ever. */
const ANIMATION = makeGif(8, 8, PALETTE, [
  { pixels: () => 1, delayMs: 100 },
  { pixels: () => 2, delayMs: 50 },
  { pixels: () => 3, delayMs: 250 },
]);
const STILL_HASH = 'a'.repeat(64);
const ANIMATION_HASH = 'b'.repeat(64);

/** Six frames of 100 ms, for ever. */
const LONG_ANIMATION = makeGif(
  8,
  8,
  PALETTE,
  Array.from({ length: 6 }, (_, n) => ({ pixels: () => n % 4, delayMs: 100 })),
);
const LONG_HASH = 'd'.repeat(64);
/** The bytes of one decoded 8×8 frame. */
const FRAME_BYTES = 8 * 8 * 4;

/**
 * A decoder of the pictures above whose textures are labelled with what they are; the frames
 * `broken` cannot be decoded.
 */
function fakeDecoder(broken: readonly number[] = []): PictureDecoder & { decoded: string[] } {
  const decoded: string[] = [];
  const texture = (label: string, width: number, height: number) => {
    const made = new Texture();
    Object.defineProperty(made, 'label', { value: label });
    Object.defineProperty(made, 'width', { value: width });
    Object.defineProperty(made, 'height', { value: height });
    return made;
  };
  return {
    decoded,
    fetch: async (sha256) =>
      sha256 === STILL_HASH
        ? STILL
        : sha256 === ANIMATION_HASH
          ? ANIMATION
          : sha256 === LONG_HASH
            ? LONG_ANIMATION
            : null,
    still: async (_bytes, info: Readonly<ImageInfo>) => texture('still', info.width, info.height),
    animation: async (_bytes, info) => ({
      count: info.frames,
      frame: async (index) => {
        decoded.push(`frame ${index}`);
        if (broken.includes(index)) throw new Error(`frame ${index} is damaged`);
        return texture(`frame ${index}`, info.width, info.height);
      },
      close: () => {},
    }),
  };
}

const STATE: HudState = {
  score: 123456,
  combo: 12,
  maxCombo: 345,
  accuracy: 0.98765,
  client: 'lazer',
  health: 1,
  showSkip: false,
  countdown: null,
  songProgress: null,
  keys: { ...NO_KEYS, labels: ['K1', 'K2'], down: [false, false], counts: [0, 0] },
  hitError: { unstableRate: null, marks: [], average: 0 },
  judgements: { count300: 40, count100: 3, count50: 1, countMiss: 2 },
};

function added(
  id: string,
  type: PlacedElement['type'],
  styleId: string,
  options: PlacedElement['options'],
  rect = { x: 100, y: 200, width: 400, height: 100 },
): PlacedElement {
  return {
    id,
    type,
    styleId,
    options,
    rect,
    anchor: 'auto',
    rotation: 0,
    opacity: 1,
    locked: false,
    name: null,
    visible: true,
    scenes: ['gameplay'],
  };
}

function sprites(container: Container): Sprite[] {
  const found: Sprite[] = [];
  const walk = (node: Container) => {
    if (node instanceof Sprite && !(node instanceof Text)) found.push(node);
    for (const child of node.children) walk(child);
  };
  walk(container);
  return found;
}

function texts(container: Container): Text[] {
  const found: Text[] = [];
  const walk = (node: Container) => {
    if (node instanceof Text) found.push(node);
    for (const child of node.children) walk(child);
  };
  walk(container);
  return found;
}

const label = (sprite: Sprite) => (sprite.texture as Texture & { label?: string }).label;

describe('the pictures of the asset folder', () => {
  it('load a still picture once for every element that shows it, and forget it after them', async () => {
    const media = new AssetMedia(fakeDecoder());
    const a = media.use(STILL_HASH);
    const b = media.use(STILL_HASH);
    expect(b).toBe(a);
    await a.loaded;
    expect(a.status).toBe('ready');
    expect((a.textureAt(1234) as Texture & { label: string }).label).toBe('still');
    media.release(a);
    expect(media.use(STILL_HASH)).toBe(a);
    media.release(a);
    media.release(a);
    expect(media.use(STILL_HASH)).not.toBe(a);
  });

  it('show the frame of the time, whatever the order the times come in', async () => {
    const times = [0, 99, 100, 149, 150, 399, 400, 520, 10_000, 175.5];
    const expected = [0, 0, 1, 1, 2, 2, 0, 1, 0, 2];
    for (const order of [times, [...times].reverse(), [...times].sort(() => 0.5 - Math.random())]) {
      const media = new AssetMedia(fakeDecoder());
      const picture = media.use(ANIMATION_HASH);
      await picture.loaded;
      for (const time of order) {
        await media.prepare([time]);
        const texture = picture.textureAt(time) as Texture & { label: string };
        expect(texture.label, `${time}`).toBe(`frame ${expected[times.indexOf(time)]}`);
      }
    }
  });

  it('show the frame shown last while the frame of the time is decoded (the player)', async () => {
    const decoder = fakeDecoder();
    const media = new AssetMedia(decoder);
    let changes = 0;
    media.subscribe(() => changes++);
    const picture = media.use(ANIMATION_HASH);
    await picture.loaded;
    expect(picture.textureAt(0)).toBeNull();
    await Promise.resolve();
    await Promise.resolve();
    expect((picture.textureAt(0) as Texture & { label: string }).label).toBe('frame 0');
    expect((picture.textureAt(120) as Texture & { label: string }).label).toBe('frame 0');
    await sleep(0);
    expect((picture.textureAt(120) as Texture & { label: string }).label).toBe('frame 1');
    expect(changes).toBeGreaterThanOrEqual(3);
  });

  it('keep decoded frames within their budget, but every frame an export draws', async () => {
    const media = new AssetMedia(fakeDecoder(), FRAME_BYTES * 2.5);
    const picture = media.use(LONG_HASH);
    await picture.loaded;
    // One frame after another, as the player asks: never more than the budget.
    for (let time = 0; time < 1200; time += 100) {
      await media.prepare([]);
      picture.textureAt(time);
      await sleep(0);
      expect(media.frameBytes).toBeLessThanOrEqual(FRAME_BYTES * 2.5);
    }
    // An export drawing four subframes of four frames keeps all four, past the budget.
    const times = [0, 100, 200, 300];
    await media.prepare(times);
    expect(media.frameBytes).toBe(FRAME_BYTES * 4);
    expect(times.map((time) => label(new Sprite(picture.textureAt(time)!)))).toEqual([
      'frame 0',
      'frame 1',
      'frame 2',
      'frame 3',
    ]);
    // The next frame's frames take their place.
    await media.prepare([400]);
    expect(media.frameBytes).toBeLessThanOrEqual(FRAME_BYTES * 2.5);
    expect(label(new Sprite(picture.textureAt(400)!))).toBe('frame 4');
    media.release(picture);
    expect(media.frameBytes).toBe(0);
  });

  it('stop asking for a frame that cannot be decoded, and fail an export naming the file', async () => {
    const decoder = fakeDecoder([1]);
    const media = new AssetMedia(decoder);
    const release = await media.load([{ sha256: LONG_HASH, type: 'gif', name: 'walk.gif' }]);
    const picture = media.use(LONG_HASH);
    await media.prepare([0]);
    picture.textureAt(0);
    // The frame shown last stays while frame 1 is asked for.
    expect(label(new Sprite(picture.textureAt(150)!))).toBe('frame 0');
    await sleep(0);
    expect(picture.status).toBe('failed');
    const asked = decoder.decoded.length;
    for (let n = 0; n < 5; n++) picture.textureAt(150);
    await sleep(0);
    expect(decoder.decoded.length).toBe(asked);
    await expect(media.prepare([150])).rejects.toThrow(
      /The picture "walk\.gif" cannot be shown: frame 1 is damaged/,
    );
    await expect(media.prepare([150])).rejects.toThrow(MissingPicture);
    media.release(picture);
    release();
  });

  it('fail an export clearly, naming the file, when a picture is not in the library', async () => {
    const media = new AssetMedia(fakeDecoder());
    const release = await media.load([{ sha256: STILL_HASH, type: 'png', name: 'logo.png' }]);
    release();
    await expect(
      media.load([
        { sha256: STILL_HASH, type: 'png', name: 'logo.png' },
        { sha256: 'c'.repeat(64), type: 'gif', name: 'gone.gif' },
      ]),
    ).rejects.toThrow(MissingPicture);
    await expect(
      media.load([{ sha256: 'c'.repeat(64), type: 'gif', name: 'gone.gif' }]),
    ).rejects.toThrow(/The picture "gone\.gif" is not in the library/);
  });

  it('load an export’s profile pictures apart from the asset folder’s, leaving out one that is gone', async () => {
    const decoder = fakeDecoder();
    const asked: string[] = [];
    const fetchAsset = decoder.fetch;
    // The profile pictures come under keys of their own; the asset folder's under their hash.
    decoder.fetch = async (key) => {
      asked.push(key);
      return key === avatarPictureKey(STILL_HASH) ? STILL : fetchAsset(key);
    };
    const media = new AssetMedia(decoder);
    const gone = { userId: 3, sha256: 'c'.repeat(64) };
    const { loaded, lost, release } = await media.loadAvatars([
      { userId: 2, sha256: STILL_HASH },
      gone,
    ]);
    expect(asked).toEqual([avatarPictureKey(STILL_HASH), avatarPictureKey(gone.sha256)]);
    expect(media.use(avatarPictureKey(STILL_HASH)).status).toBe('ready');
    expect(media.use(STILL_HASH)).not.toBe(media.use(avatarPictureKey(STILL_HASH)));
    // A picture no longer kept is not loaded (its player gets their initial), nor held.
    expect(loaded).toEqual([{ userId: 2, sha256: STILL_HASH }]);
    expect(lost).toEqual([gone]);
    release();
    media.release(media.use(avatarPictureKey(gone.sha256)));
    expect(asked.filter((key) => key === avatarPictureKey(gone.sha256))).toHaveLength(2);
    expect(mediaPictureUrl(avatarPictureKey(STILL_HASH))).toBe(`ord://avatar/${STILL_HASH}`);
    expect(mediaPictureUrl(STILL_HASH)).toBe(`ord://asset/${STILL_HASH}`);
  });
});

describe('the time of an element', () => {
  it("is the export's video time, or the beatmap time since the start at the play's speed", () => {
    expect(elementTime({ ...STATE, videoTime: 1500 }, 99_999)).toBe(1500);
    const sources = { introStart: 1000, clockRate: 1.5 } as HudState['widgetSources'];
    expect(elementTime({ ...STATE, widgetSources: sources } as HudState, 4000)).toBe(2000);
    expect(elementTime(STATE, -300)).toBe(0);
  });
});

describe('the text the user adds', () => {
  it('fills in the tokens of the play as it goes', () => {
    const sources = {
      playText: { player: 'Someone', artist: 'Artist', title: 'Song', diff: 'Hard', mods: 'HD' },
      difficulty: { maxCombo: 900 },
    } as unknown as HudState['widgetSources'];
    const widgets = {
      stars: 5.4321,
      pp: { current: 123.6, fc: null, ss: null },
      grade: 'SH',
      leaderboard: { rows: [], liveRank: 7 },
    } as unknown as HudState['widgets'];
    const state = { ...STATE, widgetSources: sources, widgets } as HudState;
    expect(liveTextValues(state)).toMatchObject({
      player: 'Someone',
      acc: '98.76',
      combo: '345',
      maxcombo: '900',
      misses: '2',
      stars: '5.43',
      pp: '124',
      grade: 'S',
      rank: '#7',
      // FC or the misses so far, as the thumbnail's.
      status: '2 MISSES',
    });
    expect(
      liveTextValues({ ...state, judgements: { ...state.judgements, countMiss: 0 } }).status,
    ).toBe('FC');
    // The accuracy is written as the play's client writes it: 98.765% is 98.77 on stable.
    expect(liveTextValues({ ...state, client: 'stable' }).acc).toBe('98.77');
    const text = new CustomText(CLASSIC_THEME, {
      text: '{player} | {acc}% {{pp}} {unknown} {date}{beatmap_url}',
      size: 40,
      colour: 'accent',
      weight: 'bold',
      align: 'right',
      font: 'display',
    });
    text.resize(500, 80);
    text.update(state);
    const [node] = texts(text.display);
    expect(node!.text).toBe('Someone | 98.76% {pp} {unknown} ');
    expect(node!.anchor.x).toBe(1);
    expect(node!.position.x).toBe(500);
    expect(node!.style.wordWrapWidth).toBe(500);
    expect(node!.style.fontWeight).toBe('700');
  });
});

describe('the HUD with added elements', () => {
  const layout = () => {
    const base = defaultLayout();
    base.elements.push(
      added('custom-1', 'text', 'builtin:text.plain', { text: 'Hello {player}' }),
      added('custom-2', 'image', 'builtin:image.plain', { file: STILL_HASH, fit: 'contain' }),
      added('custom-3', 'image', 'builtin:image.plain', { file: '' }),
    );
    return base;
  };

  it('draws each into its box at its size, the picture fitted whole', async () => {
    const media = new AssetMedia(fakeDecoder());
    const hud = new Hud(NO_TEXTURES, defaultSkinIni(), WINDOWS, {
      layout: layout(),
      theme: CLASSIC_THEME,
      media,
    });
    expect(hud.warnings).toEqual([]);
    const boxes = hud.boxes(FULL_HD.frame);
    expect(boxes.get('custom-1')).toEqual({ x: 100, y: 200, width: 400, height: 100 });
    hud.layout(FULL_HD);
    await sleep(0);
    // The first frame asks the pictures of the library to load; the next one draws them.
    hud.update(STATE, 0);
    await sleep(0);
    await media.prepare([0]);
    hud.update(STATE, 0);
    const holders = hud.container.children.slice(-3);
    // Drawn at the box's size: a placement without any scaling at 1080p.
    for (const holder of holders) expect(holder.scale.x).toBeCloseTo(1, 9);
    expect(holders[0]!.position.x).toBeCloseTo(100, 9);
    // The 40×20 picture in a 400×100 box: 200×100, centred.
    const [picture] = sprites(holders[1]!);
    expect(label(picture!)).toBe('still');
    expect(picture!.visible).toBe(true);
    expect(picture!.scale.x).toBeCloseTo(5, 9);
    expect(picture!.position.x).toBeCloseTo(100, 9);
    // No picture chosen: nothing.
    expect(sprites(holders[2]!).every((sprite) => !sprite.visible)).toBe(true);
    hud.destroy();
  });
});

describe('the clock of the pictures in the preview', () => {
  it("shows the frame of the look's clock, and an export's own video time first", async () => {
    const media = new AssetMedia(fakeDecoder());
    const base = defaultLayout();
    base.elements.push(
      added('custom-1', 'image', 'builtin:image.plain', { file: ANIMATION_HASH, fit: 'fill' }),
    );
    // A clock as across a cut: beatmap time 10,000 is element time 120 (the second frame).
    const clock = (time: number): number | null => (time >= 10_000 ? time - 9_880 : null);
    const hud = new Hud(NO_TEXTURES, defaultSkinIni(), WINDOWS, {
      layout: base,
      theme: CLASSIC_THEME,
      media,
      clock,
    });
    hud.layout(FULL_HD);
    await sleep(0);
    /** The frame shown at beatmap time `time`, the frame of element time `at` decoded first. */
    const shownAt = async (state: HudState, time: number, at: number): Promise<string> => {
      // The first update asks for the picture (an export holds it before its first frame).
      hud.update(state, time);
      await sleep(0);
      await media.prepare([at]);
      hud.update(state, time);
      const [sprite] = sprites(hud.container.children.at(-1) as Container);
      return label(sprite!) ?? '';
    };
    expect(await shownAt(STATE, 10_000, 120)).toBe('frame 1');
    expect(await shownAt(STATE, 10_100, 220)).toBe('frame 2');
    // Where the clock has no time, from the playback's start.
    expect(await shownAt(STATE, 50, 50)).toBe('frame 0');
    // An export's frame carries its own.
    expect(await shownAt({ ...STATE, videoTime: 420 }, 10_000, 420)).toBe('frame 0');
    // A look without a clock (the retargeted one) falls back again: 10,000 is a whole loop.
    expect(hud.retarget({ layout: base, theme: CLASSIC_THEME, media })).toBe(true);
    expect(await shownAt(STATE, 10_000, 10_000)).toBe('frame 0');
    hud.destroy();
  });
});

describe("the first frame of an export's pictures", () => {
  it('shows a still picture and the first frame of an animation in the first draw', async () => {
    const media = new AssetMedia(fakeDecoder());
    const base = defaultLayout();
    base.elements.push(
      added('custom-1', 'image', 'builtin:image.plain', { file: STILL_HASH, fit: 'contain' }),
      added('custom-2', 'image', 'builtin:image.plain', { file: ANIMATION_HASH, fit: 'contain' }),
    );
    // As an export does before its first frame: the files are loaded and held, then the frames
    // of the clocks it will draw are decoded.
    const release = await media.load([
      { sha256: STILL_HASH, type: 'png', name: 'still.png' },
      { sha256: ANIMATION_HASH, type: 'gif', name: 'walker.gif' },
    ]);
    await media.prepare([0]);
    const hud = new Hud(NO_TEXTURES, defaultSkinIni(), WINDOWS, {
      layout: base,
      theme: CLASSIC_THEME,
      media,
    });
    hud.layout(FULL_HD);
    await sleep(0);
    // One draw, none before it.
    hud.update({ ...STATE, videoTime: 0 }, 0);
    const [still] = sprites(hud.container.children.at(-2) as Container);
    const [walker] = sprites(hud.container.children.at(-1) as Container);
    expect(still!.visible && label(still!)).toBe('still');
    expect(walker!.visible && label(walker!)).toBe('frame 0');
    hud.destroy();
    release();
  });
});
