// The compositor with a recording draw kit and fakes for the renderer and the elements: what it asks the kit to draw (with which map, opacity, crop and target) for the
// layers of a plan. Drawing itself needs a GPU; the e2e tests export real frames with it.
import { CLASSIC_THEME } from '@ord/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PLAYFIELD_SEED, clipLayers } from '@ord/core/edit';
import type { ClipLayer, FrameAdvance, FramePlan, Layer, Placement } from '@ord/core/edit';
import { croppedBox, placementMap } from '../src/geometry/affine.ts';
import { Compositor } from '../src/export/compose/compositor.ts';
import type { CompositorInput } from '../src/export/compose/compositor.ts';
import { gameplay, timeline, videoTrack } from '../../core/test/edit-fixtures.ts';
import { SKIN_HEALTH_STYLE } from '../src/render/hud/element-layers.ts';

interface Call {
  op: string;
  [key: string]: unknown;
}

const hoisted = vi.hoisted(() => ({
  calls: [] as { op: string; [key: string]: unknown }[],
  /** What the fake failure effect does to the stage when updated, and the effects let go. */
  effect: { lastProgress: -1, destroyed: [] as unknown[] },
}));

vi.mock('../src/export/compose/draw-kit.ts', () => ({
  DrawKit: class {
    texture(name: string) {
      return { texture: name };
    }
    floatTargets() {
      return false;
    }
    clearBlack(target: unknown) {
      hoisted.calls.push({ op: 'clearBlack', target });
    }
    clearTransparent(target: unknown) {
      hoisted.calls.push({ op: 'clearTransparent', target });
    }
    draw(display: unknown, target: unknown) {
      hoisted.calls.push({ op: 'draw', display, target });
    }
    drawMapped(
      contents: { alpha?: number; name?: string }[],
      map: unknown,
      opacity: number,
      crop: unknown,
      target: unknown,
    ) {
      hoisted.calls.push({
        op: 'drawMapped',
        contents: contents.map((item) => item.name ?? 'object'),
        alphas: contents.map((item) => item.alpha),
        map,
        opacity,
        crop,
        target,
      });
    }
    drawTexture(texture: unknown, map: unknown, opacity: number, crop: unknown, target: unknown) {
      hoisted.calls.push({ op: 'drawTexture', texture, map, opacity, crop, target });
    }
    blend(textures: unknown[], alphas: number[], target: unknown, clear: string) {
      hoisted.calls.push({ op: 'blend', textures, alphas, target, clear });
    }
    filterBelow(target: unknown, filter: unknown, amount?: number) {
      hoisted.calls.push({ op: 'filterBelow', target, filter, amount });
    }
    blurBelow(target: unknown, strength: number) {
      hoisted.calls.push({ op: 'blurBelow', target, strength });
    }
    present(texture: unknown) {
      hoisted.calls.push({ op: 'present', texture });
    }
    addInto() {}
    destroy() {}
  },
}));

vi.mock('../src/export/compose/offline-card.ts', () => ({
  OfflineCard: class {
    display = { name: 'offline', scale: { set() {} }, position: { set() {} } };
    update(width: number, height: number, fileName: string) {
      hoisted.calls.push({ op: 'offline', width, height, fileName });
    }
    destroy() {}
  },
}));

vi.mock('../src/render/background-view.ts', () => ({
  BackgroundView: class {
    display = { name: 'background' };
    readonly picture: unknown;
    constructor(picture: unknown) {
      this.picture = picture;
    }
    update(frame: unknown, look: unknown) {
      hoisted.calls.push({ op: 'backgroundUpdate', picture: this.picture, frame, look });
    }
    destroy() {}
  },
}));

vi.mock('../src/render/storyboard/storyboard-view.ts', () => ({
  StoryboardView: class {
    readonly part: string;
    readonly display: { name: string };
    constructor(_storyboard: unknown, _pictures: unknown, part: string) {
      this.part = part;
      this.display = { name: part === 'front' ? 'storyboard front' : 'storyboard' };
    }
    update(time: number, _frame: unknown, _shown: unknown, _dim: unknown, passing: boolean) {
      hoisted.calls.push({
        op: 'storyboardUpdate',
        time,
        part: this.part,
        ...(passing ? {} : { failing: true }),
      });
    }
    picturesAt(time: number, into: Set<string>, passing: boolean) {
      into.add(`${this.part}@${time}${passing ? '' : ' failing'}`);
    }
    destroy() {}
  },
}));

vi.mock('../src/scenes/failure-effect.ts', () => ({
  createFailureEffect: (style: string, options: { data: unknown }) => ({
    // The data it was made from, to tell which effect is drawn.
    display: { name: 'effect', data: options.data },
    // The freeze takes the colour from what is below it, the classic effect does not.
    filterBelow: style === 'freeze' ? { name: 'desaturate' } : null,
    gameplayTime: (at: number) => at,
    update(
      look: {
        stage: { y: number; alpha: number; filters: unknown };
        play: { y: number; alpha: number };
      },
      progress: number,
    ) {
      hoisted.effect.lastProgress = progress;
      look.stage.y = 999;
      look.stage.alpha = 0.1;
      look.stage.filters = [{ name: 'tint' }];
      look.play.y = 500;
      look.play.alpha = 0.2;
    },
    destroy() {
      hoisted.effect.destroyed.push(options.data);
    },
  }),
}));

const SIZE = { width: 960, height: 540 };
/** Frame pixels per reference pixel at that size. */
const PER = 0.5;
const FRAME = { x: 0, y: 0, width: 1920, height: 1080 };

function placement(extra: Partial<Placement> = {}): Placement {
  return {
    rect: null,
    position: [0, 0],
    scale: 1,
    rotation: 0,
    opacity: 1,
    crop: [0, 0, 0, 0],
    ...extra,
  };
}

function play(extra: Record<string, unknown> = {}): Layer {
  return {
    kind: 'play',
    clipId: 'clip',
    session: 'clip',
    track: 0,
    time: 1000,
    look: { ...DEFAULT_PLAYFIELD_SEED.look },
    placement: placement(),
    ...extra,
  } as Layer;
}

function element(id: string, extra: Record<string, unknown> = {}): Layer {
  return {
    kind: 'element',
    clipId: `clip-${id}`,
    track: 1,
    look: id,
    type: 'score',
    anchor: 'auto',
    placement: placement(),
    clock: 0,
    offline: null,
    data: { kind: 'result' },
    card: null,
    ...extra,
  } as Layer;
}

function planOf(...layers: Layer[]): FramePlan {
  return { layers, durationMs: 10_000 };
}

interface Rig {
  compositor: Compositor;
  /** Where the stage was asked to be drawn: the playfield's rect and the target. */
  stages: { rect: unknown; target: unknown; shot: number }[];
  stage: { y: number; alpha: number; filters: unknown };
  play: { y: number; alpha: number };
  game: { contextLost: boolean };
  /** The looks the renderers were set to draw a play with, in order (`setPlayLook`), and which environment's renderer drew. */
  setLooks: unknown[];
  shown: string[];
  /** The state each element was shown with, in order. */
  states: unknown[];
  /** How many shots a frame that was only gone through took the cursor trail and shakes of. */
  tracked: number[];
  /** The sessions' steps, in order: `update` for a drawn frame, `advance` for one gone through. */
  steps: string[];
}

/** The ids of elements that have a part (the rest are missing-file stand-ins) are `known`. */
function rig(extra: Partial<CompositorInput> = {}, known: string[] = []): Rig {
  const stages: Rig['stages'] = [];
  const stage = { y: 5, alpha: 0.8, filters: null as unknown };
  const playLook = { y: 0, alpha: 1 };
  const shown: string[] = [];
  const states: unknown[] = [];
  const tracked: number[] = [];
  const steps: string[] = [];
  const setLooks: unknown[] = [];
  const game = {
    contextLost: false,
    pixiRenderer: {},
    setPlayLook(look: unknown) {
      setLooks.push(look);
    },
    stageLook: { stage, play: playLook },
    backgroundPicture: { name: 'picture' },
    setPlayfield() {},
    trackShot() {
      tracked.push(1);
    },
    drawTo(_frame: unknown, target: unknown, options: { shot: number }) {
      stages.push({ rect: null, target, shot: options.shot });
    },
  };
  // One holder pair for each look, as the real part is shared by the clips of its look: `show`
  // names its front by the anchor it was last shown with, so that a draw tells whose state it
  // was drawn with.
  const holders = new Map<
    string,
    { under: { name: string; alpha: number } | null; front: { name: string; alpha: number } }
  >();
  const parts = (id: string, anchor: string) => {
    let held = holders.get(id);
    if (held === undefined) {
      held = {
        under: id.startsWith('under') ? { name: `${id}:under`, alpha: 1 } : null,
        front: { name: `${id}:front`, alpha: 1 },
      };
      holders.set(id, held);
    }
    held.front.name = anchor === 'auto' ? `${id}:front` : `${id}:front@${anchor}`;
    return held;
  };
  const elements = {
    has: (id: string) => known.includes(id),
    box: (_id: string, rect: unknown) => rect ?? { x: 100, y: 100, width: 400, height: 200 },
    styleOf: (id: string) => (id === 'health' ? SKIN_HEALTH_STYLE : 'style'),
    show: (id: string, _rect: unknown, anchor: string, state: unknown) => {
      shown.push(id);
      states.push(state);
      return parts(id, anchor);
    },
    textLines: () => null,
  };
  const games = { host: game, of: () => game };
  const input = {
    games,
    // The failure effect of the layer `fail` is drawn in the theme of its clip.
    timeline: {
      video: [{ clips: [{ kind: 'fail', id: 'fail', duration: 1, theme: CLASSIC_THEME }] }],
    },
    facts: { play: { start: 0, end: 60_000, failTime: null, clockRate: 1 } },
    size: SIZE,
    makeShot: (index: number) => ({
      session: {
        prepare() {},
        begin() {},
        update: () => void steps.push(`update ${index}`),
        advance: () => void steps.push(`advance ${index}`),
        stop() {},
      },
      music: { set() {} },
      captured: { frame: { hud: {} }, notifications: [] },
      index,
      time: Number.NaN,
    }),
    scenes: new Map(),
    sceneData: null,
    theme: {},
    storyboard: null,
    elements,
    result: {},
    playfieldAnchor: 'auto',
    resolvedRects: new Map(),
    ...extra,
  } as unknown as CompositorInput;
  const compositor = new Compositor(input);
  return {
    compositor,
    stages,
    stage,
    play: playLook,
    game,
    setLooks,
    shown,
    states,
    tracked,
    steps,
  };
}

/** What going through `plan`'s frame needs of it: the playbacks it reads and its plays and failure effects. */
function advanceOf(plan: FramePlan): FrameAdvance {
  const reads: FrameAdvance['reads'] = [];
  const stages: FrameAdvance['stages'] = [];
  for (const layer of clipLayers(plan.layers)) {
    const read =
      layer.kind === 'play'
        ? { session: layer.session, time: layer.time }
        : layer.kind === 'element' && layer.data.kind === 'replay'
          ? layer.data
          : null;
    if (read !== null && !reads.some((known) => known.session === read.session)) reads.push(read);
    if (layer.kind === 'play') {
      stages.push({
        kind: 'play',
        session: layer.session,
        look: layer.look,
        rect: layer.placement.rect,
      });
    } else if (layer.kind === 'fail') {
      const { clipId, style, progress } = layer;
      stages.push({ kind: 'fail', clipId, style, progress, rect: layer.placement.rect });
    }
  }
  return { reads, stages };
}

/** Composes `plan` as a frame, or with `advanceOnly` only goes through it. */
function frame(rigged: Rig, plan: FramePlan, advanceOnly = false): void {
  rigged.compositor.beginFrame();
  if (advanceOnly) rigged.compositor.advanceFrame(advanceOf(plan), 0);
  else rigged.compositor.compose(plan, 0, null);
  rigged.compositor.endFrame();
}

function callsOf(op: string): Call[] {
  return hoisted.calls.filter((call) => call.op === op);
}

beforeEach(() => {
  hoisted.calls.length = 0;
});

describe('the plays', () => {
  it('draws a play at rest straight onto the canvas, on black and with no texture', () => {
    const rigged = rig();
    frame(rigged, planOf(play()));
    expect(rigged.stages).toEqual([{ rect: null, target: null, shot: 0 }]);
    expect(hoisted.calls).toEqual([{ op: 'clearBlack', target: null }]);
  });

  it('draws each play with the renderer of its clip’s skin and with its clip’s own cursor and 300s', () => {
    // Two renderers, one for each skin; what each was asked to draw is told apart by the renderer.
    const drawn: string[] = [];
    const fakeGame = (name: string) => ({
      pixiRenderer: {},
      setPlayfield() {},
      setPlayLook(look: { cursorSize: number; hideHit300: boolean }) {
        drawn.push(`${name} look ${look.cursorSize} ${look.hideHit300}`);
      },
      drawTo(_frame: unknown, _target: unknown, options: { shot: number }) {
        drawn.push(`${name} draw shot ${options.shot}`);
      },
      trackShot() {},
    });
    const a = fakeGame('a');
    const b = fakeGame('b');
    const rigged = rig({
      games: {
        host: a,
        of: (look: { skinId: string }) => (look.skinId === 'imported:b' ? b : a),
      } as never,
    });
    const first = { ...DEFAULT_PLAYFIELD_SEED.look, cursorSize: 1.5 };
    const second = { ...DEFAULT_PLAYFIELD_SEED.look, skinId: 'imported:b', hideHit300: false };
    frame(
      rigged,
      planOf(
        play({ clipId: 'one', session: 'one', look: first }),
        play({ clipId: 'two', session: 'two', track: 1, look: second }),
      ),
    );
    expect(drawn).toEqual(['a look 1.5 true', 'a draw shot 0', 'b look 1 false', 'b draw shot 1']);
  });

  it('draws a play with a transform into a texture and lays it on black, after its map and crop', () => {
    const own = placement({
      scale: 0.5,
      position: [100, -50],
      rotation: 10,
      crop: [0.1, 0, 0, 0.2],
    });
    const rigged = rig();
    frame(rigged, planOf(play({ placement: own })));
    expect(rigged.stages).toEqual([{ rect: null, target: { texture: 'play:0' }, shot: 0 }]);
    // The play is drawn apart on a transparent texture, which is laid on the black.
    expect(hoisted.calls.map((call) => call.op)).toEqual([
      'clearBlack',
      'clearTransparent',
      'drawTexture',
    ]);
    const [draw] = callsOf('drawTexture');
    expect(draw).toMatchObject({
      texture: { texture: 'play:0' },
      opacity: 1,
      target: null,
      // The map turns about the centre of the playfield's box; the crop is of the whole frame.
      map: placementMap(own, [960, 540], PER),
      crop: croppedBox(FRAME, own.crop, PER),
    });
  });

  it('crops a play by the whole frame even when its rectangle places the playfield elsewhere', () => {
    // The picture is the whole rendered frame; the rectangle only places the playfield in it.
    const own = placement({
      rect: { x: 300, y: 200, width: 640, height: 480 },
      crop: [0.1, 0, 0.2, 0.3],
    });
    const rigged = rig();
    frame(rigged, planOf(play({ placement: own })));
    expect(callsOf('drawTexture')[0]).toMatchObject({
      crop: croppedBox(FRAME, own.crop, PER),
      map: placementMap(own, [620, 440], PER),
    });
  });

  it('takes the playfield’s box as the centre when the clip has no rectangle of its own', () => {
    const own = placement({ scale: 0.5 });
    const box = { x: 100, y: 200, width: 400, height: 300 };
    const rigged = rig({ resolvedRects: new Map([['playfield', box]]) });
    frame(rigged, planOf(play({ placement: own })));
    expect(callsOf('drawTexture')[0]!.map).toEqual(placementMap(own, [300, 350], PER));
  });

  it('uses a texture, not the canvas, for a half-transparent play', () => {
    const faded = rig();
    frame(faded, planOf(play({ placement: placement({ opacity: 0.5 }) })));
    expect(callsOf('drawTexture')[0]).toMatchObject({
      opacity: 0.5,
      texture: { texture: 'play:0' },
    });
  });

  it('draws the second play over the first through a texture, whatever its transform', () => {
    const rigged = rig();
    frame(
      rigged,
      planOf(play(), play({ clipId: 'b', session: 'b', placement: placement({ scale: 0.4 }) })),
    );
    expect(rigged.stages.map((stage) => stage.target)).toEqual([null, { texture: 'play:1' }]);
    expect(callsOf('clearBlack')).toHaveLength(1);
    expect(callsOf('drawTexture')).toHaveLength(1);
  });

  it('draws a second play at rest straight too: they have no background to cover each other', () => {
    const rigged = rig();
    frame(rigged, planOf(play(), play({ clipId: 'b', session: 'b' })));
    expect(rigged.stages.map((stage) => stage.target)).toEqual([null, null]);
    expect(callsOf('drawTexture')).toEqual([]);
  });

  it('does nothing visible in a frame that is only gone through, but goes through the sessions', () => {
    const rigged = rig();
    frame(rigged, planOf(play({ placement: placement({ scale: 0.5 }) })), true);
    expect(hoisted.calls).toEqual([]);
    expect(rigged.stages).toEqual([]);
    expect(rigged.tracked).toHaveLength(1);
    expect(rigged.steps).toEqual(['advance 0']);
  });

  it('goes through every session a plan reads once, and a dissolve’s two sides in order', () => {
    const rigged = rig({}, ['hud']);
    const sides = {
      from: play({ clipId: 'a', session: 'a' }),
      to: play({ clipId: 'b', session: 'b' }),
    };
    const plan = planOf(
      { kind: 'dissolve', amount: 0.5, ...sides } as unknown as Layer,
      element('hud', { data: { kind: 'replay', session: 'a', time: 5 } }),
    );
    frame(rigged, plan, true);
    expect(rigged.steps).toEqual(['advance 0', 'advance 1']);
    expect(rigged.tracked).toHaveLength(2);
    // No element is brought to a state in a frame that is gone through.
    expect(rigged.shown).toEqual([]);
    frame(rigged, planOf(sides.from, sides.to, plan.layers[1]!));
    expect(rigged.steps.slice(2)).toEqual(['update 0', 'update 1']);
    expect(rigged.shown).toEqual(['hud']);
  });
});

const backgroundLayer = (extra: Record<string, unknown> = {}): Layer =>
  ({
    kind: 'background',
    clipId: 'bg',
    track: 0,
    placement: placement(),
    dim: 0.6,
    blur: 20,
    colour: null,
    ...extra,
  }) as Layer;

describe('the background', () => {
  it('draws the renderer’s picture, blurred and dimmed as the clip says, on black, under the play', () => {
    const rigged = rig();
    frame(rigged, planOf(backgroundLayer(), play()));
    expect(hoisted.calls.map((call) => call.op)).toEqual([
      'clearBlack',
      'backgroundUpdate',
      'drawMapped',
    ]);
    // The blur is in pixels of the 1080 high reference frame: 20 of them are 10 at this size.
    expect(callsOf('backgroundUpdate')[0]).toMatchObject({
      picture: { name: 'picture' },
      frame: SIZE,
      look: { blur: 10, dim: 0.6 },
    });
    expect(callsOf('drawMapped')[0]).toMatchObject({
      contents: ['background'],
      opacity: 1,
      map: placementMap(placement(), [960, 540], PER),
      crop: croppedBox(FRAME, placement().crop, PER),
    });
    // The play is drawn over it, straight onto the canvas, without clearing it again.
    expect(rigged.stages).toEqual([{ rect: null, target: null, shot: 0 }]);
  });

  it('is laid under a placement’s opacity and crop', () => {
    const own = placement({ opacity: 0.4, crop: [0.1, 0, 0, 0.2] });
    const rigged = rig();
    frame(rigged, planOf(backgroundLayer({ placement: own })));
    expect(callsOf('drawMapped')[0]).toMatchObject({
      opacity: 0.4,
      crop: croppedBox(FRAME, own.crop, PER),
    });
  });

  it('is only the black of the frame when the beatmap has no picture', () => {
    const rigged = rig();
    (rigged.game as unknown as { backgroundPicture: unknown }).backgroundPicture = null;
    frame(rigged, planOf(backgroundLayer()));
    expect(hoisted.calls).toEqual([{ op: 'clearBlack', target: null }]);
  });

  it('fills the frame with the clip’s colour, undimmed, when the beatmap has no picture', () => {
    const rigged = rig();
    (rigged.game as unknown as { backgroundPicture: unknown }).backgroundPicture = null;
    frame(rigged, planOf(backgroundLayer({ colour: '#0c1220' })));
    expect(hoisted.calls.map((call) => call.op)).toEqual(['clearBlack', 'drawMapped']);
    expect(callsOf('drawMapped')[0]).toMatchObject({
      opacity: 1,
      map: placementMap(placement(), [960, 540], PER),
    });
    expect(callsOf('backgroundUpdate')).toEqual([]);
  });

  it('is laid out in the box of its clip, cut to it, and blurred as much less', () => {
    const rect = { x: 480, y: 270, width: 960, height: 540 };
    const rigged = rig();
    const own = placement({ rect, position: [10, 20] });
    frame(rigged, planOf(backgroundLayer(), backgroundLayer({ placement: own })));
    // At half the size of the frame, and 0.5 output pixels per reference pixel.
    expect(callsOf('backgroundUpdate').map((call) => [call.frame, call.look])).toEqual([
      [SIZE, { blur: 10, dim: 0.6 }],
      [
        { width: 480, height: 270 },
        { blur: 5, dim: 0.6 },
      ],
    ]);
    expect(callsOf('drawMapped')[1]).toMatchObject({
      map: { a: 1, b: 0, c: 0, d: 1, tx: 245, ty: 145 },
      crop: { x: 0, y: 0, width: 480, height: 270 },
    });
  });

  it('turns and scales about the middle of its box, and crops that box', () => {
    const rect = { x: 480, y: 270, width: 960, height: 540 };
    const rigged = rig();
    const own = placement({ rect, scale: 2, crop: [0.25, 0, 0, 0.5] });
    frame(rigged, planOf(backgroundLayer({ placement: own })));
    // Twice as large about its middle, which is the frame's: the box covers the frame.
    expect(callsOf('drawMapped')[0]).toMatchObject({
      map: { a: 2, d: 2, tx: 0, ty: 0 },
      crop: { x: 120, y: 0, width: 360, height: 135 },
    });
  });

  it('is not drawn in a frame that is only gone through', () => {
    const rigged = rig();
    frame(rigged, planOf(backgroundLayer()), true);
    expect(hoisted.calls).toEqual([]);
  });
});

describe('the storyboard', () => {
  const storyboardLayer = (extra: Record<string, unknown> = {}): Layer =>
    ({
      kind: 'storyboard',
      clipId: 'sb',
      track: 1,
      placement: placement(),
      time: 5000,
      dim: 0.7,
      frame: 'beatmap',
      ...extra,
    }) as Layer;
  const source = (replacesBackground: boolean, skinSprites = false) =>
    ({
      storyboard: { widescreen: true },
      contents: { back: true, front: true, samples: [], ...(skinSprites ? { skinSprites } : {}) },
      textures: {},
      pictures: (skin: { skinId: string; ignoreBeatmapSkin: boolean } | null) => ({
        name: (path: string) =>
          skin === null ? path : `${skin.skinId}${skin.ignoreBeatmapSkin ? '!' : ''}/${path}`,
      }),
      replacesBackground,
    }) as unknown as CompositorInput['storyboard'];
  const named = (call: Call) =>
    call.op === 'drawMapped'
      ? `drawMapped:${(call.contents as string[]).join('+')}`
      : call.op === 'draw'
        ? `draw:${(call.display as { name?: string }).name ?? 'black'}`
        : call.op === 'drawTexture'
          ? `drawTexture:${(call.texture as { texture: string }).texture}`
          : call.op === 'clearTransparent'
            ? `clearTransparent:${(call.target as { texture: string }).texture}`
            : call.op;

  it('lays one that does not replace the background straight on, with no black of its own', () => {
    const rigged = rig({ storyboard: source(false) });
    frame(rigged, planOf(backgroundLayer(), storyboardLayer()));
    expect(hoisted.calls.map(named)).toEqual([
      'clearBlack',
      'backgroundUpdate',
      'drawMapped:background',
      'storyboardUpdate',
      'drawMapped:storyboard',
    ]);
  });

  it('draws the background under one that replaces it, and stands it on black of its own', () => {
    const rigged = rig({ storyboard: source(true) });
    frame(rigged, planOf(backgroundLayer(), storyboardLayer()));
    expect(hoisted.calls.map(named)).toEqual([
      'clearBlack',
      'backgroundUpdate',
      'drawMapped:background',
      'storyboardUpdate',
      'clearTransparent:storyboard',
      'draw:storyboard base',
      'draw:storyboard',
      'drawTexture:storyboard',
    ]);
    expect(callsOf('drawTexture')[0]).toMatchObject({ opacity: 1, target: null });
  });

  it('fades and transforms the black together with the sprites, as one picture', () => {
    const own = placement({ opacity: 0.5, scale: 0.5, position: [200, 100], crop: [0.1, 0, 0, 0] });
    const rigged = rig({ storyboard: source(true) });
    frame(rigged, planOf(backgroundLayer(), storyboardLayer({ placement: own })));
    // The black and the sprites go into the picture as they are; only the picture is faded and
    // moved, so what is under a half faded or shrunk clip shows through it or around it.
    const intoPicture = hoisted.calls.filter(
      (call) =>
        call.op === 'draw' && (call.target as { texture?: string })?.texture === 'storyboard',
    );
    expect(intoPicture).toHaveLength(2);
    expect(callsOf('drawMapped').map((call) => call.contents)).toEqual([['background']]);
    expect(callsOf('drawTexture')[0]).toMatchObject({
      texture: { texture: 'storyboard' },
      opacity: 0.5,
      map: placementMap(own, [960, 540], PER),
      crop: croppedBox(FRAME, own.crop, PER),
    });
  });

  it('draws the front part with a view of its own, over what is under it and never on black', () => {
    const rigged = rig({ storyboard: source(true) });
    frame(
      rigged,
      planOf(
        storyboardLayer({ track: 0 }),
        backgroundLayer({ track: 1 }),
        storyboardLayer({ clipId: 'front', track: 2, part: 'front', time: 6000 }),
      ),
    );
    expect(hoisted.calls.map(named)).toEqual([
      'clearBlack',
      'storyboardUpdate',
      'clearTransparent:storyboard',
      'draw:storyboard base',
      'draw:storyboard',
      'drawTexture:storyboard',
      'backgroundUpdate',
      'drawMapped:background',
      'storyboardUpdate',
      'drawMapped:storyboard front',
    ]);
    expect(callsOf('storyboardUpdate')).toEqual([
      { op: 'storyboardUpdate', time: 5000, part: 'back' },
      { op: 'storyboardUpdate', time: 6000, part: 'front' },
    ]);
  });

  it("draws and loads the storyboard in the play's state at the layer's time", () => {
    const rigged = rig({
      storyboard: source(false),
      facts: {
        play: { start: 0, end: 60_000, failTime: null, clockRate: 1 },
        storyboardFailing: [{ start: 5500, end: 6500 }],
      } as unknown as CompositorInput['facts'],
    });
    frame(
      rigged,
      planOf(
        storyboardLayer({ track: 0 }),
        storyboardLayer({ clipId: 'front', track: 1, part: 'front', time: 6000 }),
      ),
    );
    expect(callsOf('storyboardUpdate')).toEqual([
      { op: 'storyboardUpdate', time: 5000, part: 'back' },
      { op: 'storyboardUpdate', time: 6000, part: 'front', failing: true },
    ]);
    const pictures = new Set<string>();
    rigged.compositor.storyboardPictures(
      [storyboardLayer() as ClipLayer, storyboardLayer({ part: 'front', time: 6000 }) as ClipLayer],
      pictures,
    );
    expect([...pictures]).toEqual(['back@5000', 'front@6000 failing']);
  });

  it('asks each part for the pictures of its own layers', () => {
    const rigged = rig({ storyboard: source(false) });
    const pictures = new Set<string>();
    rigged.compositor.storyboardPictures(
      [storyboardLayer() as ClipLayer, storyboardLayer({ part: 'front', time: 7000 }) as ClipLayer],
      pictures,
    );
    expect([...pictures]).toEqual(['back@5000', 'front@7000']);
  });

  it("looks the pictures up in no skin unless the storyboard asks for the skin's", () => {
    const rigged = rig({ storyboard: source(false) });
    const pictures = new Set<string>();
    const skin = { skinId: 'imported:b', ignoreBeatmapSkin: true };
    rigged.compositor.storyboardPictures([storyboardLayer({ skin }) as ClipLayer], pictures);
    expect([...pictures]).toEqual(['back@5000']);
  });

  it("looks the pictures of a storyboard that asks for them up in each clip's own skin", () => {
    const rigged = rig({ storyboard: source(false, true) });
    const pictures = new Set<string>();
    rigged.compositor.storyboardPictures(
      [
        storyboardLayer({ skin: { skinId: 'imported:b', ignoreBeatmapSkin: true } }) as ClipLayer,
        storyboardLayer({ skin: { skinId: 'imported:c', ignoreBeatmapSkin: false } }) as ClipLayer,
        // Without a skin of its own: the beatmap's files alone, whatever the playfield's.
        storyboardLayer() as ClipLayer,
      ],
      pictures,
    );
    expect([...pictures]).toEqual(['imported:b!/back@5000', 'imported:c/back@5000', 'back@5000']);
  });

  it('is drawn in the box of its clip and cut to it, with or without black of its own', () => {
    const rect = { x: 0, y: 270, width: 960, height: 540 };
    const map = { a: 1, d: 1, tx: 0, ty: 135 };
    const crop = { x: 0, y: 0, width: 480, height: 270 };
    const layer = storyboardLayer({ placement: placement({ rect }) });
    frame(rig({ storyboard: source(false) }), planOf(layer));
    expect(callsOf('drawMapped')[0]).toMatchObject({ contents: ['storyboard'], map, crop });
    hoisted.calls.length = 0;
    frame(rig({ storyboard: source(true) }), planOf(layer));
    expect(callsOf('drawTexture')[0]).toMatchObject({ map, crop });
  });

  it('lets a background on a track above it cover it', () => {
    const rigged = rig({ storyboard: source(true) });
    frame(rigged, planOf(storyboardLayer({ track: 0 }), backgroundLayer({ track: 1 })));
    expect(hoisted.calls.map(named)).toEqual([
      'clearBlack',
      'storyboardUpdate',
      'clearTransparent:storyboard',
      'draw:storyboard base',
      'draw:storyboard',
      'drawTexture:storyboard',
      'backgroundUpdate',
      'drawMapped:background',
    ]);
  });
});

describe('the failure effect', () => {
  const fail = (extra: Record<string, unknown> = {}): Layer =>
    ({
      kind: 'fail',
      clipId: 'fail',
      track: 0,
      style: 'classic',
      progress: 0.3,
      placement: placement(),
      ...extra,
    }) as Layer;
  const withEffect = (): Rig => rig({ sceneData: {} as CompositorInput['sceneData'] });

  it('draws the frozen play with the failure effect clip’s own look, not the first playfield’s', () => {
    // The play before it draws with Clean at cursor size 1; the failure effect's own look is
    // another skin with a bigger cursor: that renderer draws, with that cursor and those 300s.
    const drawn: string[] = [];
    const fakeGame = (name: string) => ({
      pixiRenderer: {},
      contextLost: false,
      stageLook: { stage: { y: 0, alpha: 1, filters: null }, play: { y: 0, alpha: 1 } },
      setPlayfield() {},
      setPlayLook(look: { cursorSize: number; hideHit300: boolean }) {
        drawn.push(`${name} look ${look.cursorSize} ${look.hideHit300}`);
      },
      drawTo() {
        drawn.push(`${name} draw`);
      },
      trackShot() {
        drawn.push(`${name} track`);
      },
    });
    const a = fakeGame('a');
    const b = fakeGame('b');
    const own = { ...DEFAULT_PLAYFIELD_SEED.look, skinId: 'imported:b', cursorSize: 2.5 };
    const rigged = rig({
      games: {
        host: a,
        of: (look: { skinId: string }) => (look.skinId === 'imported:b' ? b : a),
      } as never,
      sceneData: {} as CompositorInput['sceneData'],
      timeline: {
        video: [
          {
            clips: [
              { kind: 'playfield', id: 'g', start: 0, look: DEFAULT_PLAYFIELD_SEED.look },
              { kind: 'fail', id: 'fail', duration: 1, theme: CLASSIC_THEME, look: own },
            ],
          },
        ],
      } as never,
    });
    frame(rigged, planOf(fail()));
    expect(drawn).toEqual(['b look 2.5 true', 'b draw']);
    drawn.length = 0;
    frame(rigged, planOf(fail()), true);
    expect(drawn).toEqual(['b look 2.5 true', 'b track']);
  });

  it('draws two failure effects each with its own look', () => {
    const looks: number[] = [];
    const game = {
      pixiRenderer: {},
      contextLost: false,
      stageLook: { stage: { y: 0, alpha: 1, filters: null }, play: { y: 0, alpha: 1 } },
      setPlayfield() {},
      setPlayLook(look: { cursorSize: number }) {
        looks.push(look.cursorSize);
      },
      drawTo() {},
      trackShot() {},
    };
    const rigged = rig({
      games: { host: game, of: () => game } as never,
      sceneData: {} as CompositorInput['sceneData'],
      timeline: {
        video: [
          {
            clips: [
              {
                kind: 'fail',
                id: 'one',
                duration: 1,
                theme: CLASSIC_THEME,
                look: { ...DEFAULT_PLAYFIELD_SEED.look, cursorSize: 1.2 },
              },
              {
                kind: 'fail',
                id: 'two',
                duration: 1,
                theme: CLASSIC_THEME,
                look: { ...DEFAULT_PLAYFIELD_SEED.look, cursorSize: 3 },
              },
            ],
          },
        ],
      } as never,
    });
    frame(rigged, planOf(fail({ clipId: 'one' }), fail({ clipId: 'two', track: 1 })));
    expect(looks).toEqual([1.2, 3]);
  });

  it('goes through the playback of a failure effect in a frame that is only gone through, drawing nothing', () => {
    const rigged = withEffect();
    frame(rigged, planOf(fail()), true);
    expect(rigged.steps).toEqual(['advance 0']);
    expect(rigged.tracked).toHaveLength(1);
    expect(rigged.stages).toEqual([]);
    expect(hoisted.calls).toEqual([]);
  });

  it('draws the effect over the play and puts the stage back as it was', () => {
    const rigged = withEffect();
    frame(rigged, planOf(fail()));
    expect(hoisted.effect.lastProgress).toBe(0.3);
    expect(callsOf('draw')[0]).toMatchObject({ display: { name: 'effect' }, target: null });
    expect(rigged.stage).toEqual({ y: 5, alpha: 0.8, filters: null });
    expect(rigged.play).toEqual({ y: 0, alpha: 1 });
  });

  it('puts the stage back when drawing fails, and keeps a list of filters it had', () => {
    const rigged = withEffect();
    const filters = [{ name: 'own' }];
    rigged.stage.filters = filters;
    rigged.game.contextLost = true;
    expect(() => frame(rigged, planOf(fail()))).toThrow(/graphics card stopped responding/);
    expect(rigged.stage.y).toBe(5);
    expect(rigged.stage.alpha).toBe(0.8);
    expect(rigged.stage.filters).toEqual(filters);
  });

  it('lays a transformed effect through a texture with the effect drawn into it', () => {
    const rigged = withEffect();
    const own = placement({ opacity: 0.5 });
    frame(rigged, planOf(fail({ placement: own })));
    expect(callsOf('draw')[0]).toMatchObject({
      display: { name: 'effect' },
      target: { texture: 'play:0' },
    });
    expect(callsOf('drawTexture')[0]).toMatchObject({
      opacity: 0.5,
      texture: { texture: 'play:0' },
    });
    expect(rigged.stage).toEqual({ y: 5, alpha: 0.8, filters: null });
  });

  it('crops the failure effect by the whole frame, whatever rectangle the playfield is in', () => {
    const own = placement({
      rect: { x: 300, y: 200, width: 640, height: 480 },
      crop: [0.1, 0.2, 0, 0],
      scale: 0.5,
    });
    const rigged = withEffect();
    frame(rigged, planOf(fail({ placement: own })));
    expect(callsOf('drawTexture')[0]).toMatchObject({ crop: croppedBox(FRAME, own.crop, PER) });
  });

  it('takes the colour out of everything drawn so far, with a freeze', () => {
    const rigged = withEffect();
    frame(rigged, planOf(backgroundLayer(), fail({ style: 'freeze' })));
    // The frame is composed in a texture, which the filter can read, and copied to the canvas.
    const composed = { texture: 'canvas' };
    expect(callsOf('filterBelow')).toEqual([
      { op: 'filterBelow', target: composed, filter: { name: 'desaturate' } },
    ]);
    expect(hoisted.calls.map((call) => call.op)).toEqual([
      'clearBlack',
      'backgroundUpdate',
      'drawMapped',
      'filterBelow',
      'draw',
      'present',
    ]);
    expect(callsOf('clearBlack')[0]).toMatchObject({ target: composed });
    expect(callsOf('present')[0]).toMatchObject({ texture: composed });
    expect(callsOf('draw')[0]).toMatchObject({ display: { name: 'effect' }, target: composed });
  });

  it('filters the frame before the effect’s overlay and not at all for the classic effect', () => {
    const classic = withEffect();
    frame(classic, planOf(backgroundLayer(), fail()));
    expect(callsOf('filterBelow')).toEqual([]);
    expect(callsOf('present')).toEqual([]);
  });

  it('takes the colour out below a transformed freeze too, and lays the overlay with the clip’s map', () => {
    const rigged = withEffect();
    const own = placement({ opacity: 0.5 });
    frame(rigged, planOf(backgroundLayer(), fail({ style: 'freeze', placement: own })));
    expect(callsOf('drawTexture')[0]).toMatchObject({
      opacity: 0.5,
      texture: { texture: 'play:0' },
    });
    expect(hoisted.calls.map((call) => call.op).slice(-4)).toEqual([
      'drawTexture',
      'filterBelow',
      'drawMapped',
      'present',
    ]);
    expect(callsOf('drawMapped').at(-1)).toMatchObject({ contents: ['effect'], opacity: 0.5 });
  });

  it('takes the colour out only as far as the layer is there, in the middle of its dissolve', () => {
    const rigged = withEffect();
    const half = placement({ opacity: 0.5 });
    frame(rigged, planOf(backgroundLayer(), fail({ style: 'freeze', placement: half })));
    // The grey is half way: the kit blends the filtered picture with the unfiltered one by this.
    expect(callsOf('filterBelow')).toMatchObject([{ amount: 0.5 }]);
  });

  it('is made again from scene data made again, and kept for the same data', () => {
    const first = { name: 'first' } as unknown as CompositorInput['sceneData'];
    const rigged = rig({ sceneData: first });
    frame(rigged, planOf(fail()));
    expect(callsOf('draw')[0]).toMatchObject({ display: { data: first } });
    hoisted.effect.destroyed.length = 0;
    // The same data with other views: the effect stays.
    rigged.compositor.setScenes(new Map(), first);
    expect(hoisted.effect.destroyed).toEqual([]);
    // A board answered late: the effect made from the old data goes, and the new data's is drawn.
    const second = { name: 'second' } as unknown as CompositorInput['sceneData'];
    rigged.compositor.setScenes(new Map(), second);
    expect(hoisted.effect.destroyed).toEqual([first]);
    hoisted.calls.length = 0;
    frame(rigged, planOf(fail()));
    expect(callsOf('draw')[0]).toMatchObject({ display: { data: second } });
  });

  it('draws just the play when the job has no scene data', () => {
    const rigged = rig();
    frame(rigged, planOf(fail()));
    expect(callsOf('draw')).toEqual([]);
    expect(rigged.stages).toHaveLength(1);
  });
});

describe('the elements', () => {
  it('draws an element under its map, opacity and crop of its own box', () => {
    const own = placement({
      opacity: 0.5,
      scale: 2,
      crop: [0, 0.5, 0, 0],
      rect: { x: 10, y: 20, width: 200, height: 100 },
    });
    const rigged = rig({}, ['hud']);
    frame(rigged, planOf(element('hud', { placement: own })));
    const box = { x: 10, y: 20, width: 200, height: 100 };
    expect(callsOf('drawMapped')[0]).toMatchObject({
      contents: ['hud:front'],
      opacity: 0.5,
      map: placementMap(own, [110, 70], PER),
      crop: croppedBox(box, own.crop, PER),
    });
  });

  it('draws nothing for an element that is not visible or whose data is missing', () => {
    const rigged = rig({}, ['hud']);
    frame(rigged, planOf(element('hud', { placement: placement({ opacity: 0 }) })));
    // A live element whose play is not in the plan.
    frame(rigged, planOf(element('hud', { data: { kind: 'live', play: 3 } })));
    expect(callsOf('drawMapped')).toEqual([]);
  });

  it('draws an element that waits for the skin’s health bar after it, and the rest in layer order', () => {
    const rigged = rig({}, ['under-a', 'health', 'plain', 'under-b']);
    frame(
      rigged,
      planOf(element('under-a'), element('plain'), element('health'), element('under-b')),
    );
    expect(callsOf('drawMapped').flatMap((call) => call.contents as string[])).toEqual([
      'under-a:under',
      'plain:front',
      'health:front',
      // The front of the element before the bar waits for it; the one after is drawn at once.
      'under-a:front',
      'under-b:under',
      'under-b:front',
    ]);
  });

  it('shows the part of a look with each clip’s state right before drawing that clip’s layer', () => {
    // Two clips of one look (the halves of a split clip) share one part; here each has its own anchor.
    const rigged = rig({}, ['hud']);
    frame(
      rigged,
      planOf(
        element('hud', { anchor: 'left' }),
        element('hud', { clipId: 'clip-other', anchor: 'right' }),
      ),
    );
    expect(rigged.shown).toEqual(['hud', 'hud']);
    // Drawn as each was shown, not both as the last one.
    expect(callsOf('drawMapped').flatMap((call) => call.contents as string[])).toEqual([
      'hud:front@left',
      'hud:front@right',
    ]);
  });

  it('shows the part again, with the clip’s own state, when a deferred front is drawn', () => {
    const rigged = rig({}, ['under-a', 'health']);
    frame(
      rigged,
      planOf(
        element('under-a', { anchor: 'left' }),
        element('under-a', { clipId: 'clip-other', anchor: 'right' }),
        element('health'),
      ),
    );
    expect(callsOf('drawMapped').flatMap((call) => call.contents as string[])).toEqual([
      'under-a:under',
      'under-a:under',
      'health:front',
      // The fronts wait for the bar; each is brought to its own clip's state again as it is drawn.
      'under-a:front@left',
      'under-a:front@right',
    ]);
    // Shown once when each layer was reached, and once more for each deferred front.
    expect(rigged.shown).toEqual(['under-a', 'under-a', 'health', 'under-a', 'under-a']);
  });

  it('draws what waits at the end when there is no health bar', () => {
    const rigged = rig({}, ['under-a']);
    frame(rigged, planOf(element('under-a')));
    expect(callsOf('drawMapped').flatMap((call) => call.contents as string[])).toEqual([
      'under-a:under',
      'under-a:front',
    ]);
  });

  it('draws nothing for an element at no opacity, and draws it once it has some', () => {
    const rigged = rig({}, ['hud']);
    frame(rigged, planOf(element('hud', { placement: placement({ opacity: 0 }) })));
    expect(callsOf('drawMapped')).toEqual([]);
    frame(rigged, planOf(element('hud', { placement: placement({ opacity: 0.2 }) })));
    expect(callsOf('drawMapped')).toHaveLength(1);
  });

  it('goes through an element in a frame that is only gone through without drawing it', () => {
    const rigged = rig({}, ['hud']);
    frame(rigged, planOf(element('hud')), true);
    expect(hoisted.calls).toEqual([]);
    frame(rigged, planOf(element('hud')));
    expect(callsOf('drawMapped')).toHaveLength(1);
  });

  it('draws the placeholder card for an element whose file is missing, in its box', () => {
    const rect = { x: 50, y: 60, width: 300, height: 120 };
    const own = placement({ rect, crop: [0, 0, 0.5, 0], opacity: 0.7 });
    const rigged = rig();
    frame(rigged, planOf(element('lost', { placement: own, offline: { fileName: 'cam.png' } })));
    expect(callsOf('offline')).toEqual([
      { op: 'offline', width: 300, height: 120, fileName: 'cam.png' },
    ]);
    expect(callsOf('drawMapped')[0]).toMatchObject({
      contents: ['offline'],
      opacity: 0.7,
      map: placementMap(own, [200, 120], PER),
      crop: croppedBox(rect, own.crop, PER),
    });
  });
});

describe('the cards', () => {
  const RESULT = { live: null, finalTag: false };
  const cardLayer = (look: string, sceneTime: number, sceneDuration: number, track = 0) =>
    ({
      kind: 'scene',
      clipId: `s${track}`,
      track,
      scene: 'playerCard',
      look,
      sceneTime,
      sceneDuration,
      placement: placement(),
    }) as Layer;

  it('draws a scene card over the whole frame, cropped by the frame', () => {
    const own = placement({ crop: [0, 0.5, 0, 0], opacity: 0.9 });
    const view = { display: { name: 'card' }, update: vi.fn() };
    const rigged = rig({
      scenes: new Map([['look-a', view]]) as unknown as CompositorInput['scenes'],
    });
    const layer = { ...cardLayer('look-a', 200, 1500), placement: own } as Layer;
    frame(rigged, planOf(layer));
    // The view is told the card's own time and length.
    expect(view.update).toHaveBeenCalledWith(200, 1500, RESULT);
    expect(callsOf('drawMapped')[0]).toMatchObject({
      contents: ['card'],
      opacity: 0.9,
      map: placementMap(own, [960, 540], PER),
      crop: croppedBox(FRAME, own.crop, PER),
    });
  });

  it('draws a card whose own view is still made with the view and the values it had', () => {
    const [before, made] = [{ player: { name: 'Before' } }, { player: { name: 'After' } }];
    const old = { display: { name: 'old' }, update: vi.fn() };
    const view = { display: { name: 'new' }, update: vi.fn() };
    const layer = { ...cardLayer('look-b', 200, 1500), own: made } as Layer;
    const heldScenes = new Map([['s0', { view: old, own: before }]]);
    const waiting = rig({
      scenes: new Map(),
      heldScenes: heldScenes as unknown as CompositorInput['heldScenes'],
    });
    frame(waiting, planOf(layer));
    expect(old.update).toHaveBeenCalledWith(200, 1500, { ...RESULT, own: before });
    const there = rig({
      scenes: new Map([['look-b', view]]) as unknown as CompositorInput['scenes'],
      heldScenes: heldScenes as unknown as CompositorInput['heldScenes'],
    });
    frame(there, planOf(layer));
    expect(view.update).toHaveBeenCalledWith(200, 1500, { ...RESULT, own: made });
    expect(old.update).toHaveBeenCalledTimes(1);
  });

  it('gives a card that reads the replay the HUD of its session until the play has its result', () => {
    const view = { display: { name: 'card' }, update: vi.fn() };
    const rigged = rig({
      scenes: new Map([['look-a', view]]) as unknown as CompositorInput['scenes'],
      facts: {
        play: { start: 0, end: 60_000, failTime: null, clockRate: 1 },
        decidedAt: 9000,
      } as unknown as CompositorInput['facts'],
    });
    const card = (time: number, track: number): Layer =>
      ({
        ...cardLayer('look-a', 200, 1500, track),
        data: { kind: 'replay', session: 'a', time },
      }) as Layer;
    frame(rigged, planOf(play({ session: 'a' }), card(8999, 1), card(9000, 2)));
    // One playback for the play and both cards.
    expect(rigged.steps).toEqual(['update 0']);
    expect(view.update.mock.calls.map((call) => call[2] as unknown)).toEqual([
      { live: expect.any(Object), finalTag: false },
      RESULT,
    ]);
    frame(rigged, planOf({ ...cardLayer('look-a', 200, 1500), finalTag: true } as Layer));
    expect(view.update).toHaveBeenLastCalledWith(200, 1500, { live: null, finalTag: true });
    frame(rigged, planOf(cardLayer('look-a', 200, 1500)));
    expect(view.update).toHaveBeenLastCalledWith(200, 1500, RESULT);
  });

  it('draws nothing of such a card while its playback has no HUD, as of an element', () => {
    const view = { display: { name: 'card' }, update: vi.fn() };
    const captured = { frame: { hud: null as object | null }, notifications: [] };
    const session = { prepare() {}, begin() {}, update() {}, advance() {}, stop() {} };
    const rigged = rig({
      scenes: new Map([['look-a', view]]) as unknown as CompositorInput['scenes'],
      makeShot: ((index: number) => ({
        session,
        music: { set() {} },
        captured,
        index,
        time: Number.NaN,
      })) as unknown as CompositorInput['makeShot'],
    });
    const data = { kind: 'replay', session: 'a', time: 1000 };
    const plan = planOf({ ...cardLayer('look-a', 200, 1500), data } as Layer);
    frame(rigged, plan);
    expect(view.update).not.toHaveBeenCalled();
    expect(callsOf('drawMapped')).toEqual([]);
    captured.frame.hud = {};
    frame(rigged, plan);
    expect(view.update).toHaveBeenCalledTimes(1);
    expect(callsOf('drawMapped').map((call) => call.contents)).toEqual([['card']]);
  });

  it('fails when the graphics context was lost, also in a frame without a play', () => {
    const rigged = rig();
    rigged.game.contextLost = true;
    expect(() => frame(rigged, planOf())).toThrow(/graphics card stopped responding/);
  });

  it('takes the view of the card’s own look, not of its scene: two looks of one scene draw apart', () => {
    const a = { display: { name: 'a' }, update: vi.fn() };
    const b = { display: { name: 'b' }, update: vi.fn() };
    const rigged = rig({
      scenes: new Map([
        ['look-a', a],
        ['look-b', b],
      ]) as unknown as CompositorInput['scenes'],
    });
    frame(rigged, planOf(cardLayer('look-a', 100, 1000, 0), cardLayer('look-b', 300, 2000, 1)));
    expect(callsOf('drawMapped').map((call) => call.contents)).toEqual([['a'], ['b']]);
    expect(a.update).toHaveBeenCalledWith(100, 1000, RESULT);
    expect(b.update).toHaveBeenCalledWith(300, 2000, RESULT);
  });

  it('draws two cards of one look in one frame with the time of each', () => {
    const times: [number, number][] = [];
    const view = {
      display: { name: 'shared' },
      update: vi.fn((time: number, length: number) => times.push([time, length])),
    };
    const rigged = rig({
      scenes: new Map([['look-a', view]]) as unknown as CompositorInput['scenes'],
    });
    frame(rigged, planOf(cardLayer('look-a', 100, 1000, 0), cardLayer('look-a', 700, 900, 1)));
    // The view is brought to each card's time just before it is drawn.
    expect(times).toEqual([
      [100, 1000],
      [700, 900],
    ]);
    expect(callsOf('drawMapped').map((call) => call.contents)).toEqual([['shared'], ['shared']]);
  });

  it('draws nothing for a card whose look has no view (it could not be made)', () => {
    const rigged = rig({ scenes: new Map() as unknown as CompositorInput['scenes'] });
    frame(rigged, planOf(cardLayer('missing', 100, 1000)));
    expect(callsOf('drawMapped')).toEqual([]);
  });
});

describe('what a card does to the picture under it', () => {
  const behind = (dim: number, blur: number): Layer => ({ kind: 'behind', track: 1, dim, blur });

  it('blurs, then darkens all that was drawn before it, and nothing after it', () => {
    const rigged = rig({}, ['low', 'high']);
    frame(rigged, planOf(element('low'), behind(0.7, 28), element('high')));
    // The frame is composed in a texture, which the filter can read, and copied to the canvas.
    const target = { texture: 'canvas' };
    expect(hoisted.calls.map((call) => call.op)).toEqual([
      'clearBlack',
      'drawMapped',
      'blurBelow',
      'drawMapped',
      'drawMapped',
      'present',
    ]);
    expect(callsOf('blurBelow')).toEqual([{ op: 'blurBelow', target, strength: 28 * PER }]);
    const [low, black, high] = callsOf('drawMapped');
    expect(low).toMatchObject({ contents: ['low:front'], target });
    expect(black).toMatchObject({ contents: ['Graphics'], alphas: [0.7], opacity: 1, target });
    expect(high).toMatchObject({ contents: ['high:front'], target });
  });

  it('is drawn straight onto the canvas when it only darkens', () => {
    const rigged = rig({}, ['low']);
    frame(rigged, planOf(element('low'), behind(0.5, 0)));
    expect(callsOf('present')).toEqual([]);
    expect(callsOf('drawMapped').at(-1)).toMatchObject({ alphas: [0.5], target: null });
  });

  it('reaches the front of an element that waits for a health bar on a track above the card', () => {
    const rigged = rig({}, ['under-a', 'health']);
    frame(rigged, planOf(element('under-a'), behind(0.5, 0), element('health')));
    expect(callsOf('drawMapped').flatMap((call) => call.contents as string[])).toEqual([
      'under-a:under',
      'under-a:front',
      'Graphics',
      'health:front',
    ]);
  });

  it('acts on the black of the frame when nothing is under the card', () => {
    const rigged = rig();
    frame(rigged, planOf(behind(0.7, 28)));
    expect(hoisted.calls[0]).toMatchObject({ op: 'clearBlack', target: { texture: 'canvas' } });
  });
});

describe('a frame that is only gone through', () => {
  it('draws nothing', () => {
    const advanced = rig();
    frame(advanced, planOf(play()), true);
    expect(hoisted.calls).toEqual([]);
  });
});

describe('the clips fades', () => {
  it('draws a clip faded in its placement’s opacity, an element as well', () => {
    const rigged = rig({}, ['hud']);
    const faded = placement({ opacity: 0.25 });
    frame(rigged, planOf(play({ placement: faded }), element('hud', { placement: faded })));
    expect(callsOf('drawTexture')[0]).toMatchObject({ opacity: 0.25 });
    expect(callsOf('drawMapped').map((call) => call.opacity)).toEqual([0.25]);
  });
});

describe('the skin a text writes', () => {
  const CLEAN = { ...DEFAULT_PLAYFIELD_SEED.look, skinId: 'builtin:clean' };
  const FLAT = { ...DEFAULT_PLAYFIELD_SEED.look, skinId: 'builtin:flat' };
  /** A play cut in two clips: the first Clean, the second Flat. */
  const split = () =>
    timeline({
      video: [
        videoTrack('main', [
          gameplay('a', 0, 1000, 2000, { look: CLEAN }),
          gameplay('b', 1000, 2000, 3000, { look: FLAT }),
        ]),
      ],
    });
  const skinsOf = (rigged: Rig): (string | undefined)[] =>
    rigged.states.map((state) => (state as { skinId?: string }).skinId);
  const text = (data: Record<string, unknown>): Layer => element('words', { type: 'text', data });
  const readsReplay = text({ kind: 'replay', session: 'a', time: 1500 });
  const readsResult = text({ kind: 'result' });
  /** Draws `layers` at video time `at`. */
  const drawAt = (rigged: Rig, at: number, ...layers: Layer[]): void => {
    rigged.compositor.beginFrame();
    rigged.compositor.compose(planOf(...layers), at, null);
    rigged.compositor.endFrame();
  };

  it('is the skin of the play the frame’s picture draws, and the other elements are not given one', () => {
    const rigged = rig({ timeline: split() }, ['words', 'score']);
    drawAt(rigged, 500, play({ look: CLEAN }), readsReplay, element('score'));
    drawAt(rigged, 1500, play({ look: FLAT }), readsReplay);
    expect(skinsOf(rigged)).toEqual(['builtin:clean', undefined, 'builtin:flat']);
  });

  it('does not depend on the replay range the text reads, nor on its source being the result', () => {
    const rigged = rig({ timeline: split() }, ['words']);
    drawAt(rigged, 1500, play({ look: FLAT }), readsReplay, readsResult);
    drawAt(rigged, 500, play({ look: CLEAN }), readsResult);
    expect(skinsOf(rigged)).toEqual(['builtin:flat', 'builtin:flat', 'builtin:clean']);
  });

  it('follows the frame’s picture, not the subframe’s time, across a cut in a motion-blurred frame', () => {
    const rigged = rig({ timeline: split() }, ['words']);
    // The frame starts in the first clip; its subframe at 1200 is past the cut at 1000, but the
    // plan (chosen by the frame's own time) still shows the first clip.
    drawAt(rigged, 1200, play({ look: CLEAN }), readsReplay);
    expect(skinsOf(rigged)).toEqual(['builtin:clean']);
  });

  it('is the first clip’s skin where no play is drawn', () => {
    const rigged = rig({ timeline: split() }, ['words']);
    drawAt(rigged, 9000, readsReplay);
    expect(skinsOf(rigged)).toEqual(['builtin:clean']);
  });
});
