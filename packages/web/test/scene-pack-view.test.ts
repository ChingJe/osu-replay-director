/**
 * A scene drawn from a style pack: the clock it runs on (compressed for a short clip, and not for
 * the card's own entrance and exit), the events of the scene, where the card sits in a frame of
 * another shape, and that a frame is a function of the moment alone. The pack here shows its
 * clock and events as texts, so what the view puts in the scope can be read off the display.
 */
import { CLASSIC_THEME, DEFAULT_BOARD_QUERY, validateStylePack } from '@ord/core';
import type { BoardQuery, SceneData, StylePackManifest } from '@ord/core';
import { ImageSource, Texture, Text } from 'pixi.js';
import type { Container } from 'pixi.js';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { packResources, preparePacks } from '../src/render/pack/pack-resources.ts';
import type { PackSource } from '../src/render/pack/pack-resources.ts';
import { withoutMissingPictures } from '../src/scenes/card-play.ts';
import { ScenePackView } from '../src/scenes/scene-pack-view.ts';
import type { Picture } from '../src/render/media/asset-media.ts';
import type { ScenePackSource, ScenePictures } from '../src/scenes/scene-pack-view.ts';
import type { HudState } from '../src/render/types.ts';
import { cardLook, easeOut } from '../src/scenes/scene-timing.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

fakeTextMeasuring();
useRecordingCanvases();

class Bitmap {
  readonly width = 4;
  readonly height = 4;
  readonly close = vi.fn();
}
beforeEach(() => vi.stubGlobal('ImageBitmap', Bitmap));
afterEach(() => vi.unstubAllGlobals());

/** A scene pack that writes its clock, the time since each of its events and a few values. */
function manifest(scene: Record<string, unknown>): StylePackManifest {
  const text = (id: string, source: string, y: number): Record<string, unknown> => ({
    type: 'text',
    id,
    text: source,
    x: 10,
    y,
    size: 20,
  });
  return {
    format: 'osu-replay-director/style',
    formatVersion: 1,
    id: 'test:results.clock',
    type: 'results',
    name: 'Clock',
    version: '1.0.0',
    author: 'tester',
    license: 'CC0-1.0',
    box: { width: 1920, height: 1080, resize: 'scale' },
    place: { x: 0, y: 0 },
    scene,
    keyframes: { fade: { '0%': { opacity: 0 }, '100%': { opacity: 1 } } },
    root: [
      text('time', '{fixed(scene.time, 0)}', 0),
      text('length', '{fixed(scene.length, 0)}', 30),
      text('enter', '{fixed(since(scene.enter) ?? -1, 0)}', 60),
      text('exit', '{fixed(since(scene.exit) ?? -1, 0)}', 90),
      text('name', '{player.name} {play.score.text} {client}', 120),
      text(
        'pictures',
        "{player.avatar == null ? 'no avatar' : 'avatar'} {beatmap.background == null ? 'no background' : 'background'}",
        150,
      ),
      {
        type: 'rect',
        id: 'rise',
        x: 0,
        y: 200,
        width: 50,
        height: 50,
        fill: '#ffffff',
        animations: [{ keyframes: 'fade', on: 'scene.enter', duration: 1000, easing: 'linear' }],
      },
    ],
  } as unknown as StylePackManifest;
}

const DATA: SceneData = sampleSceneData({ online: false, failed: false });

/** The pack and a view of it, made once its resources have loaded. */
async function open(
  scene: Record<string, unknown>,
  data: SceneData = DATA,
  images: ScenePictures = { avatar: null, background: null },
  board?: BoardQuery,
  source: StylePackManifest = manifest(scene),
  options: Record<string, string> = {},
): Promise<{ view: ScenePackView; pack: ScenePackSource }> {
  const result = validateStylePack(JSON.parse(JSON.stringify(source)), [], {
    allowBuiltin: false,
  });
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  const pack = { manifest: result.pack.manifest, sha256: null } as ScenePackSource;
  await preparePacks([pack as PackSource]);
  const view = new ScenePackView({
    pack,
    options,
    theme: CLASSIC_THEME,
    data,
    images,
    board,
  });
  view.layout({ width: 1920, height: 1080 });
  return { view, pack };
}

/** Every Pixi text under `node`, in drawing order. */
function texts(node: Container): string[] {
  const found: string[] = [];
  const walk = (current: Container): void => {
    if (current instanceof Text) found.push(current.text);
    for (const child of current.children) walk(child as Container);
  };
  walk(node);
  return found;
}

/** The texts under `node` that are drawn: no part of the way to them is hidden. */
function visibleTexts(node: Container): string[] {
  if (!node.visible) return [];
  if (node instanceof Text) return [node.text];
  return node.children.flatMap((child) => visibleTexts(child as Container));
}

/** The card (what the view scales and fades) and the pack's own display inside it. */
function card(view: ScenePackView): Container {
  return view.display.children[0] as Container;
}

function rise(view: ScenePackView): number {
  // The rect is the last node the pack draws; its Graphics carries the opacity.
  const nodes = card(view).children[0]!.children[0]!.children;
  return nodes[nodes.length - 1]!.alpha;
}

describe('a pack of the first format version in a card that counts on with the replay', () => {
  const hudAt = (score: number): Readonly<HudState> =>
    ({
      score,
      accuracy: 0.9,
      combo: 12,
      maxCombo: 34,
      judgements: { count300: 9, count100: 1, count50: 0, countMiss: 0 },
      hitError: { unstableRate: null },
      widgets: { time: 0, grade: 'A', pp: { current: 12, fcNow: 34 } },
      widgetSources: {
        markedFailTime: null,
        sliderBreakTimes: [],
        player: null,
        boards: () => null,
      },
    }) as unknown as HudState;
  const scoreOf = (view: ScenePackView): string => texts(view.display)[4]!.split(' ').at(-2)!;

  it('writes the score of the moment, and its result again for a clip that shows that', async () => {
    const { view } = await open({ natural: 4000 });
    view.update(2000, 4000);
    const result = scoreOf(view);
    for (const score of [1234, 1234, 5678]) {
      view.update(2000, 4000, { live: hudAt(score), finalTag: false });
      expect(scoreOf(view)).toBe(score.toLocaleString('en-US'));
    }
    view.update(2000, 4000, { live: null, finalTag: true });
    expect(scoreOf(view)).toBe(result);
    view.update(2000, 4000, { live: hudAt(1234), finalTag: false });
    expect(scoreOf(view)).toBe('1,234');
    view.destroy();
  });

  it('shows the score of the moment also while the pp and the boards are not loaded', async () => {
    const { view } = await open({ natural: 4000 });
    const loading = { ...hudAt(1234), widgets: null } as Readonly<HudState>;
    view.update(2000, 4000, { live: loading, finalTag: false });
    expect(scoreOf(view)).toBe('1,234');
    view.destroy();
  });

  it('ranks the play on the board of the card', async () => {
    const boards = vi.fn(() => null);
    const hud = hudAt(1234);
    const live = { ...hud, widgetSources: { ...hud.widgetSources!, boards } };
    const query = { ...DEFAULT_BOARD_QUERY, boardSize: 7 };
    const { view } = await open({ natural: 4000 }, DATA, undefined, query);
    view.update(2000, 4000, { live, finalTag: false });
    expect(boards.mock.calls).toEqual([[query]]);
    view.destroy();
  });
});

describe('a view that two clips of one look share', () => {
  it('writes the tag for the clip that has it, and not for the next', async () => {
    const pack = {
      ...manifest({ natural: 4000 }),
      formatVersion: 5,
      root: [{ type: 'text', id: 'tag', text: 'Final', size: 20, visible: 'scene.finalTag' }],
    } as unknown as StylePackManifest;
    const { view } = await open({ natural: 4000 }, DATA, undefined, undefined, pack);
    const shown: boolean[] = [];
    for (const finalTag of [false, true, false]) {
      view.update(2000, 4000, { live: null, finalTag });
      shown.push(visibleTexts(view.display).includes('Final'));
    }
    expect(shown).toEqual([false, true, false]);
    view.destroy();
  });
});

describe('the clock of a scene drawn from a pack', () => {
  let pack: ScenePackSource | null = null;
  afterAll(() => {
    if (pack !== null) packResources(pack).retire(true);
  });

  it('shows the clip’s time and length as they are for a clip as long as the natural length', async () => {
    const opened = await open({ natural: 4000 });
    pack = opened.pack;
    const { view } = opened;
    for (const [t, length] of [
      [0, 4000],
      [1234, 4000],
      [1234, 9000],
    ] as const) {
      view.update(t, length);
      const [time, long] = texts(view.display);
      expect([time, long]).toEqual([String(t), String(length)]);
    }
    view.destroy();
  });

  it('runs the pack’s time faster by natural ÷ length for a shorter clip', async () => {
    const { view } = await open({ natural: 4000 });
    view.update(500, 2000);
    expect(texts(view.display).slice(0, 2)).toEqual(['1000', '4000']);
    view.update(250, 1000);
    expect(texts(view.display).slice(0, 2)).toEqual(['1000', '4000']);
    view.update(0, 500);
    expect(texts(view.display).slice(0, 2)).toEqual(['0', '4000']);
    view.destroy();
  });

  it('does not compress a clip with no length', async () => {
    const { view } = await open({ natural: 4000 });
    for (const length of [0, -100]) {
      view.update(250, length);
      expect(texts(view.display).slice(0, 2)).toEqual(['250', String(length)]);
    }
    view.destroy();
  });

  it('starts the scene’s enter event at the pack’s time 0 and exits `out` before the end', async () => {
    const { view } = await open({ natural: 4000, out: 400 });
    // A clip of 2000 ms: the pack's time runs at 2, the exit is at (2000 − 400) × 2 = 3200,
    // and from there the time since it is the clip's.
    view.update(0, 2000);
    expect(texts(view.display).slice(2, 4)).toEqual(['0', '-1']);
    view.update(700, 2000);
    expect(texts(view.display).slice(2, 4)).toEqual(['1400', '-1']);
    view.update(1599, 2000);
    expect(texts(view.display).slice(2, 4)).toEqual(['3198', '-1']);
    view.update(1600, 2000);
    expect(texts(view.display).slice(2, 4)).toEqual(['3200', '0']);
    view.update(1800, 2000);
    expect(texts(view.display).slice(2, 4)).toEqual(['3600', '200']);
    view.destroy();
  });

  it('exits at the end of the clip when the card has no exit of its own', async () => {
    const { view } = await open({ natural: 4000, out: 0 });
    view.update(1999, 4000);
    expect(texts(view.display)[3]).toBe('-1');
    view.update(3999, 4000);
    expect(texts(view.display)[3]).toBe('-1');
    view.destroy();
  });

  it('never exits before the scene starts, when the exit is longer than the clip', async () => {
    const { view } = await open({ natural: 4000, out: 2000 });
    view.update(0, 1000);
    expect(texts(view.display).slice(2, 4)).toEqual(['0', '0']);
    view.destroy();
  });

  it('runs an animation of the scene’s entrance in the pack’s time, so a short clip still shows all of it', async () => {
    // The rectangle fades in over 1000 ms of the pack's time.
    const natural = await open({ natural: 4000, in: 0 });
    natural.view.update(250, 4000);
    expect(rise(natural.view)).toBeCloseTo(0.25, 9);
    natural.view.destroy();
    const short = await open({ natural: 4000, in: 0 });
    // 2000 ms long: the pack runs at 2, so at 250 ms it has seen 500 of its 1000.
    short.view.update(250, 2000);
    expect(rise(short.view)).toBeCloseTo(0.5, 9);
    short.view.update(500, 2000);
    expect(rise(short.view)).toBe(1);
    short.view.destroy();
  });

  it('shows the values of the play’s scene data', async () => {
    const { view } = await open({ natural: 4000 });
    view.update(100, 4000);
    expect(texts(view.display)[4]).toBe('Sample Player 52,418,270 stable');
    view.destroy();
  });

  it('shows a picture that did not load as no picture, whatever the data names', async () => {
    const online = sampleSceneData({ online: true, failed: false });
    online.beatmap.backgroundUrl = 'file:///background.png';
    const named = await open({ natural: 4000 }, online, {
      avatar: { key: 'avatar', textureAt: () => Texture.WHITE } as unknown as Picture,
      background: Texture.WHITE,
    });
    named.view.update(100, 4000);
    expect(texts(named.view.display)[5]).toBe('avatar background');
    named.view.destroy();
    const lost = await open({ natural: 4000 }, online, { avatar: null, background: null });
    lost.view.update(100, 4000);
    expect(texts(lost.view.display)[5]).toBe('no avatar no background');
    lost.view.destroy();
    // Each picture is judged on its own.
    const half = await open({ natural: 4000 }, online, {
      avatar: null,
      background: Texture.WHITE,
    });
    half.view.update(100, 4000);
    expect(texts(half.view.display)[5]).toBe('no avatar background');
    half.view.destroy();
  });

  it('lets go of the decoded background with the view', async () => {
    const bitmap = new Bitmap();
    const source = new ImageSource({ resource: bitmap as unknown as ImageBitmap });
    const { view } = await open(
      { natural: 4000 },
      sampleSceneData({ online: true, failed: false }),
      {
        avatar: null,
        background: new Texture({ source }),
      },
    );
    expect(bitmap.close).not.toHaveBeenCalled();
    view.destroy();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it('is a function of the moment alone: a frame is the same however the view got there', async () => {
    const shown = async (frames: [number, number][]): Promise<string> => {
      const { view } = await open({ natural: 4000 });
      for (const [t, length] of frames) view.update(t, length);
      const snapshot = JSON.stringify([
        texts(view.display),
        card(view).alpha,
        card(view).scale.x,
        rise(view),
      ]);
      view.destroy();
      return snapshot;
    };
    const direct = await shown([[1300, 2500]]);
    expect(
      await shown([
        [0, 2500],
        [2400, 2500],
        [1300, 2500],
      ]),
    ).toBe(direct);
    expect(
      await shown([
        [1300, 9000],
        [1300, 2500],
      ]),
    ).toBe(direct);
    expect(
      await shown([
        [1300, 2500],
        [1300, 2500],
      ]),
    ).toBe(direct);
  });
});

describe('the card’s own entrance and exit', () => {
  it('fade and grow the card in real time, not in the pack’s', async () => {
    const { view } = await open({ natural: 4000, in: 500, out: 400 });
    // A clip of 2000 ms: the pack's time runs at 2, the card's entrance does not.
    for (const t of [0, 125, 250, 500, 900]) {
      view.update(t, 2000);
      const look = cardLook({ inMs: 500, outMs: 400 }, t, 2000);
      expect(card(view).alpha).toBe(look.alpha);
      expect(card(view).scale.x).toBeCloseTo(look.scale, 12);
    }
    view.update(250, 2000);
    expect(card(view).alpha).toBeCloseTo(easeOut(0.5), 12);
    view.update(0, 2000);
    expect(card(view).alpha).toBe(0);
    view.destroy();
  });

  it('fade out over the last `out` ms of the clip, whatever the speed-up', async () => {
    for (const length of [2000, 4000, 8000]) {
      const { view } = await open({ natural: 4000, in: 500, out: 400 });
      view.update(length - 200, length);
      expect(card(view).alpha).toBeCloseTo(0.5, 12);
      view.update(length - 400, length);
      expect(card(view).alpha).toBe(1);
      view.update(length, length);
      expect(card(view).alpha).toBe(0);
      view.destroy();
    }
  });

  it('are left out when `in` and `out` are 0: the pack makes its own', async () => {
    const { view } = await open({ natural: 4000, in: 0, out: 0 });
    view.update(0, 4000);
    expect(card(view).alpha).toBe(1);
    expect(card(view).scale.x).toBe(1);
    view.update(4000, 4000);
    expect(card(view).alpha).toBe(1);
    expect(card(view).scale.x).toBe(1);
    view.destroy();
  });
});

describe('a card that chooses its Exit', () => {
  const scene = {
    natural: 4000,
    out: "var(--exit) == 'fade' ? 400 : 1000",
    fade: "var(--exit) == 'fade'",
  };
  const pack = (): StylePackManifest =>
    ({
      ...manifest(scene),
      formatVersion: 6,
      params: [
        {
          key: 'exit',
          label: 'Exit',
          kind: 'enum',
          default: 'slide',
          choices: ['fade', 'slide', 'sink'].map((value) => ({ value, label: value })),
        },
      ],
    }) as unknown as StylePackManifest;

  /** The card at `time` of a 4000 ms clip: how opaque it is and how long ago it began to leave. */
  async function at(
    exit: string | null,
    time: number,
    timedLength?: number,
  ): Promise<{ alpha: number; leaving: string }> {
    const options: Record<string, string> = exit === null ? {} : { exit };
    const { view } = await open(scene, DATA, undefined, undefined, pack(), options);
    view.update(time, 4000, { live: null, finalTag: false, timedLength });
    const shown = { alpha: card(view).alpha, leaving: texts(view.display)[3]! };
    view.destroy();
    return shown;
  }

  it('fades by Fade, when the program’s fade does', async () => {
    expect((await at('fade', 3800)).alpha).toBeLessThan(1);
    expect(await at('fade', 3200)).toEqual({ alpha: 1, leaving: '-1' });
  });

  it('leaves by any other way at the pack’s time, at full opacity', async () => {
    for (const exit of [null, 'slide', 'sink']) {
      expect(await at(exit, 3200)).toEqual({ alpha: 1, leaving: '200' });
      expect((await at(exit, 3800)).alpha).toBe(1);
    }
  });

  it('goes on past the end of its clip for as long as it is timed by', async () => {
    expect(await at('slide', 3800, 6000)).toEqual({ alpha: 1, leaving: '-1' });
  });
});

describe('the place of the card in a frame', () => {
  it('is at the middle of a frame of the same shape, scaled to its height', async () => {
    const { view } = await open({ natural: 4000, in: 0, out: 0 });
    view.layout({ width: 1280, height: 720 });
    view.update(100, 4000);
    expect(card(view).position.x).toBe(640);
    expect(card(view).position.y).toBe(360);
    expect(card(view).pivot.x).toBe(960);
    expect(card(view).pivot.y).toBe(540);
    expect(card(view).scale.x).toBeCloseTo(720 / 1080, 12);
    view.destroy();
  });

  it('is as large as fits, at the middle of a frame of another shape', async () => {
    const { view } = await open({ natural: 4000, in: 0, out: 0 });
    for (const [width, height] of [
      [1080, 1080],
      [1000, 1600],
      [2560, 1080],
      [1080, 1920],
      [800, 450],
    ]) {
      view.layout({ width: width!, height: height! });
      view.update(100, 4000);
      expect(card(view).position.x).toBe(width! / 2);
      expect(card(view).position.y).toBe(height! / 2);
      const scale = Math.min(width! / 1920, height! / 1080);
      expect(card(view).scale.x).toBeCloseTo(scale, 12);
      expect(card(view).scale.y).toBeCloseTo(scale, 12);
    }
    view.destroy();
  });
});

describe('the pictures a scene is without', () => {
  it('are taken out of the values that name them, and only those', () => {
    const image = { kind: 'image', source: 'avatar', id: '1' } as const;
    const values = new Map<string, unknown>([
      ['player.avatar', image],
      ['beatmap.background', image],
      ['player.name', 'x'],
    ]);
    withoutMissingPictures(values as never, { avatar: null, background: {} });
    expect(values.get('player.avatar')).toBeNull();
    expect(values.get('beatmap.background')).toBe(image);
    expect(values.get('player.name')).toBe('x');
    withoutMissingPictures(values as never, { avatar: {}, background: null });
    expect(values.get('beatmap.background')).toBeNull();
  });
});
