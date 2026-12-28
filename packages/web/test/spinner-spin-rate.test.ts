// The parts of a spinner in a video of one and of two plays, in both shapes, without WebGL.
import { REFERENCE_FRAMES, defaultSkinIni } from '@ord/core';
import type { FrameShape } from '@ord/core';
import { DEFAULT_PLAYFIELD_LOOK, PerPlay } from '@ord/core/edit';
import type { EditTimeline, FramePlan } from '@ord/core/edit';
import { Sprite, Texture, TextureSource } from 'pixi.js';
import type { Container, WebGLRenderer } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Compositor } from '../src/export/compose/compositor.ts';
import type { CompositorInput } from '../src/export/compose/compositor.ts';
import { UndrawnLog } from '../src/render/pack/undrawn.ts';
import { GameRenderer } from '../src/render/renderer.ts';
import { createObjectPlayStates } from '../src/render/types.ts';
import type { RendererConfig } from '../src/render/types.ts';
import { timeline, videoTrack } from '../../core/test/edit-fixtures.ts';
import { second } from '../../core/test/two-plays-fixtures.ts';
import { SPINNER, makeMap } from './play-helpers.ts';

beforeAll(() => {
  // PixiJS asks a canvas for a WebGL context to learn the shader precision.
  const gl = { getShaderPrecisionFormat: () => ({ precision: 23 }), getExtension: () => null };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => gl }) });
});
afterAll(() => vi.unstubAllGlobals());

const map = makeMap([SPINNER]);
const NOW = 9000;
const RATE = ['spinner-rpm', '4', '7', '7'];

const picture = (label: string): Texture =>
  new Texture({ source: new TextureSource({ width: 20, height: 20 }), label });

const COMMON = ['spinner-approachcircle', 'spinner-spin', 'spinner-clear', 'spinner-rpm'];
const SKINS = {
  'the old kind': [...COMMON, 'spinner-background', 'spinner-circle', 'spinner-metre'],
  'the new kind': [...COMMON, 'spinner-bottom', 'spinner-top', 'spinner-middle'],
};

/** The pictures of `node` that show, back to front, each where it is. */
function shownIn(node: Container): string[] {
  if (!node.visible || node.alpha === 0) return [];
  if (node instanceof Sprite) {
    if (node.texture === Texture.EMPTY) return [];
    const { a, d, tx, ty } = node.getGlobalTransform();
    return [`${node.texture.label} ${[a, d, tx, ty].map((each) => each.toFixed(3)).join(' ')}`];
  }
  return ([...node.children] as Container[]).flatMap(shownIn);
}

const nameOf = (part: string): string => part.split(' ')[0]!;

function videoOf(shape: FrameShape, plays: 1 | 2): EditTimeline {
  return {
    ...timeline({ video: [videoTrack('one', [])] }),
    ...(shape === 'vertical' ? { shape } : {}),
    ...(plays === 2 ? { others: second(0, 20_000) } : {}),
  };
}

/** Draws the spinner in `video`, in a skin that has `names`. */
function drawer(video: EditTimeline, names: readonly string[]) {
  const { width, height } = REFERENCE_FRAMES[video.shape ?? 'horizontal'];
  let drawn: string[] = [];
  const webgl = {
    canvas: { addEventListener() {}, removeEventListener() {} },
    gl: { isContextLost: () => false },
    resolution: 1,
    screen: { width, height },
    texture: { initSource() {} },
    render: (what: { container: Container }) => void drawn.push(...shownIn(what.container)),
  } as unknown as WebGLRenderer;
  const config = {
    container: { clientWidth: width, clientHeight: height },
    frame: { width, height },
    sharedRenderer: webgl,
    beatmap: map,
    hitWindows: { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
    skin: { ini: defaultSkinIni(), image: () => null, animation: () => [] },
    comboColours: [],
    backgroundUrl: null,
    options: { backgroundDim: 0, hidden: false, cursorSize: 1 },
    fixedSize: true,
    drawBackground: false,
  } as unknown as RendererConfig;
  const pictures = new Map(names.map((name) => [name, picture(name)]));
  const textures = {
    image: (name: string) => pictures.get(name) ?? null,
    animation: () => [],
    frameDuration: () => 1000,
    font: () => new Map([...'0123456789'].map((digit) => [digit, picture(digit)])),
    sources: [],
    bytes: 0,
  };
  const game: GameRenderer = Reflect.construct(GameRenderer, [config, webgl, textures, null]);
  const objects = createObjectPlayStates(map);
  Object.assign(objects[0]!, { spinnerRpm: 477.7, spinnerProgress: 0.5 });
  const compositor = new Compositor({
    games: new PerPlay({ host: game, of: () => game }),
    timeline: video,
    facts: new PerPlay({ play: { start: 0, end: 20_000, failTime: null, clockRate: 1 } }),
    size: { width, height },
    makeShot: (index: number) => ({
      session: { prepare() {}, begin() {}, update() {}, stop() {} },
      music: { set() {} },
      captured: { frame: { time: NOW, cursor: null, hud: {}, objects }, notifications: [] },
      index,
      time: Number.NaN,
    }),
    scenes: new Map(),
    storyboard: null,
    elements: new PerPlay({}),
    undrawn: new UndrawnLog(),
    results: new PerPlay({}),
    resolvedRects: new Map(),
  } as unknown as CompositorInput);
  const placement = {
    rect: null,
    position: [0, 0],
    scale: 1,
    rotation: 0,
    crop: [0, 0, 0, 0],
    opacity: 1,
  };
  const layer = { kind: 'play', clipId: 'g', session: 'g', time: NOW, placement };
  const plan = {
    layers: [{ ...layer, look: DEFAULT_PLAYFIELD_LOOK }],
    durationMs: 20_000,
  } as unknown as FramePlan;
  return {
    compositor,
    draw() {
      drawn = [];
      compositor.beginFrame();
      compositor.compose(plan, 0, null);
      compositor.endFrame();
      return drawn;
    },
  };
}

describe.each(Object.entries(SKINS))('a spinner of %s', (_, names) => {
  const draw = (shape: FrameShape, plays: 1 | 2) => drawer(videoOf(shape, plays), names).draw();
  const withoutRate = names.filter((name) => name !== 'spinner-rpm' && name !== 'spinner-clear');

  it.each<[FrameShape, 1 | 2]>([
    ['horizontal', 1],
    ['vertical', 1],
    ['horizontal', 2],
  ])('has its spins a minute in a %s video of %i', (shape, plays) => {
    const drawn = draw(shape, plays);
    expect(drawn.map(nameOf).filter((name) => RATE.includes(name))).toEqual(RATE);
    expect(drawn).toEqual(draw(shape, 1));
  });

  it('has all but its spins a minute in a vertical video of two', () => {
    const drawn = draw('vertical', 2);
    expect(drawn.map(nameOf).sort()).toEqual([...withoutRate].sort());
    expect(drawn).toEqual(draw('vertical', 1).filter((part) => !RATE.includes(nameOf(part))));
  });

  it('has them again once the video has one play', () => {
    const { compositor, draw: drawNext } = drawer(videoOf('vertical', 2), names);
    drawNext();
    compositor.setTimeline(videoOf('vertical', 1));
    expect(drawNext()).toEqual(draw('vertical', 1));
  });
});
