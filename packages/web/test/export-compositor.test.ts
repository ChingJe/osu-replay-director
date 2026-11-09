// The compositor with a recording draw kit and fakes for the renderer, the elements and the
// overlays: what it asks the kit to draw (with which map, opacity, crop and target) for the
// layers of a plan. Drawing itself needs a GPU; the e2e tests export real frames with it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FramePlan, Layer, Placement } from '@ord/core/edit';
import { IDENTITY, croppedBox, placementMap } from '../src/geometry/affine.ts';
import { Compositor, GHOSTS } from '../src/export/compose/compositor.ts';
import type { CompositorInput } from '../src/export/compose/compositor.ts';
import { SKIN_HEALTH_STYLE } from '../src/render/hud/element-layers.ts';

interface Call {
  op: string;
  [key: string]: unknown;
}

const hoisted = vi.hoisted(() => ({
  calls: [] as { op: string; [key: string]: unknown }[],
  /** What the fake failure effect does to the stage when updated. */
  effect: { lastProgress: -1 },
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
    present() {}
    addInto() {}
    destroy() {}
  },
}));

vi.mock('../src/export/transition-overlays.ts', () => {
  class Overlay {
    display = { name: 'overlay' };
    update(value: unknown) {
      hoisted.calls.push({ op: 'overlay', value });
    }
    destroy() {}
  }
  return { FastForwardBadge: Overlay, SkipCard: Overlay };
});

vi.mock('../src/export/compose/offline-card.ts', () => ({
  OfflineCard: class {
    display = { name: 'offline', scale: { set() {} }, position: { set() {} } };
    update(width: number, height: number, fileName: string) {
      hoisted.calls.push({ op: 'offline', width, height, fileName });
    }
    destroy() {}
  },
}));

vi.mock('../src/scenes/failure-effect.ts', () => ({
  createFailureEffect: () => ({
    display: { name: 'effect' },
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
    destroy() {},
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
    group: null,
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
    placement: placement(),
    mix: 1,
    ghost: null,
    ...extra,
  } as Layer;
}

function element(id: string, extra: Record<string, unknown> = {}): Layer {
  return {
    kind: 'element',
    clipId: `clip-${id}`,
    track: 1,
    elementId: id,
    placement: placement(),
    clock: null,
    offline: null,
    data: { kind: 'result' },
    card: null,
    ...extra,
  } as Layer;
}

function planOf(...layers: Layer[]): FramePlan {
  return { layers, fadeToBlack: 0, durationMs: 10_000 };
}

/** A plan with `fadeToBlack` over `layers`. */
function fadingPlan(fadeToBlack: number, ...layers: Layer[]): FramePlan {
  return { ...planOf(...layers), fadeToBlack };
}

interface Rig {
  compositor: Compositor;
  /** Where the stage was asked to be drawn: the playfield's rect and the target. */
  stages: { rect: unknown; target: unknown; shot: number }[];
  stage: { y: number; alpha: number; filters: unknown };
  play: { y: number; alpha: number };
  resets: string[];
  game: { contextLost: boolean };
  shown: string[];
  /** How many shots a dry frame went through without drawing. */
  tracked: number[];
}

/** The ids of elements that have a part (the rest are missing-file stand-ins) are `known`. */
function rig(extra: Partial<CompositorInput> = {}, known: string[] = []): Rig {
  const stages: Rig['stages'] = [];
  const stage = { y: 5, alpha: 0.8, filters: null as unknown };
  const playLook = { y: 0, alpha: 1 };
  const resets: string[] = [];
  const shown: string[] = [];
  const tracked: number[] = [];
  const game = {
    contextLost: false,
    pixiRenderer: {},
    stageLook: { stage, play: playLook },
    backgroundDim: 0.8,
    setPlayfield() {},
    trackShot() {
      tracked.push(1);
    },
    drawTo(_frame: unknown, target: unknown, options: { shot: number }) {
      stages.push({ rect: null, target, shot: options.shot });
    },
  };
  const parts = (id: string) => ({
    under: id.startsWith('under') ? { name: `${id}:under`, alpha: 1 } : null,
    front: { name: `${id}:front`, alpha: 1 },
  });
  const elements = {
    has: (id: string) => known.includes(id),
    box: (_id: string, rect: unknown) => rect ?? { x: 100, y: 100, width: 400, height: 200 },
    styleOf: (id: string) => (id === 'health' ? SKIN_HEALTH_STYLE : 'style'),
    show: (id: string) => {
      shown.push(id);
      return parts(id);
    },
    reset: (id: string) => resets.push(id),
  };
  const input = {
    game,
    timeline: { video: [] },
    facts: { play: { start: 0, end: 60_000, failTime: null, clockRate: 1 } },
    size: SIZE,
    makeShot: (index: number) => ({
      session: { prepare() {}, begin() {}, update() {}, stop() {} },
      music: { set() {} },
      captured: { frame: { hud: {} }, notifications: [] },
      index,
      time: Number.NaN,
    }),
    scenes: new Map(),
    sceneLooks: {},
    sceneData: null,
    theme: {},
    elements,
    result: {},
    playfieldAnchor: 'auto',
    resolvedRects: new Map(),
    ...extra,
  } as unknown as CompositorInput;
  const compositor = new Compositor(input);
  return { compositor, stages, stage, play: playLook, resets, game, shown, tracked };
}

/** Composes `plans` as consecutive frames (`dry` the first ones given as such). */
function frame(rigged: Rig, plan: FramePlan, dry = false): void {
  rigged.compositor.beginFrame();
  rigged.compositor.compose(plan, 0, null, dry);
  rigged.compositor.endFrame();
}

function callsOf(op: string): Call[] {
  return hoisted.calls.filter((call) => call.op === op);
}

beforeEach(() => {
  hoisted.calls.length = 0;
});

describe('the plays', () => {
  it('draws a play at rest straight onto the canvas, with no texture and no black below', () => {
    const rigged = rig();
    frame(rigged, planOf(play()));
    expect(rigged.stages).toEqual([{ rect: null, target: null, shot: 0 }]);
    expect(hoisted.calls).toEqual([]);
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
    expect(hoisted.calls.map((call) => call.op)).toEqual(['clearBlack', 'drawTexture']);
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

  it('uses a texture, not the canvas, for a half-transparent play or the right side of a crossfade', () => {
    const faded = rig();
    frame(faded, planOf(play({ placement: placement({ opacity: 0.5 }) })));
    expect(callsOf('drawTexture')[0]).toMatchObject({
      opacity: 0.5,
      texture: { texture: 'play:0' },
    });

    hoisted.calls.length = 0;
    const mixed = rig();
    frame(mixed, planOf(play({ placement: placement({ opacity: 0.5 }), mix: 0.5 })));
    // The mix multiplies the opacity.
    expect(callsOf('drawTexture')[0]).toMatchObject({ opacity: 0.25 });
  });

  it('draws the second play over the first through a texture, whatever its transform', () => {
    const rigged = rig();
    frame(
      rigged,
      planOf(play(), play({ clipId: 'b', session: 'b', placement: placement({ scale: 0.4 }) })),
    );
    expect(rigged.stages.map((stage) => stage.target)).toEqual([null, { texture: 'play:1' }]);
    expect(callsOf('clearBlack')).toEqual([]);
    expect(callsOf('drawTexture')).toHaveLength(1);
  });

  it('does not draw a play at rest straight onto a canvas that already has something', () => {
    const rigged = rig();
    frame(rigged, planOf(play(), play({ clipId: 'b', session: 'b' })));
    expect(rigged.stages.map((stage) => stage.target)).toEqual([null, { texture: 'play:1' }]);
    expect(callsOf('drawTexture')).toHaveLength(1);
  });

  it('puts the group’s map after the clip’s own and draws a grouped play through a texture', () => {
    const group = {
      pivot: [400, 300] as [number, number],
      position: [20, 0] as [number, number],
      scale: 0.5,
      rotation: 30,
    };
    // The plan has already multiplied the group's opacity into the placement's.
    const own = placement({ opacity: 0.8, scale: 1.2, group });
    const rigged = rig();
    frame(rigged, planOf(play({ placement: own, mix: 0.5 })));
    const [draw] = callsOf('drawTexture');
    expect(draw).toMatchObject({ opacity: 0.4, map: placementMap(own, [960, 540], PER) });
    expect(draw!.map).not.toEqual(placementMap({ ...own, group: null }, [960, 540], PER));
  });

  it('does nothing visible in a dry frame, but goes through the sessions', () => {
    const rigged = rig();
    frame(rigged, planOf(play({ placement: placement({ scale: 0.5 }) })), true);
    expect(hoisted.calls).toEqual([]);
    expect(rigged.stages).toEqual([]);
    expect(rigged.tracked).toHaveLength(1);
  });
});

describe('a fast-forward', () => {
  it('blends the ghosts under the newest picture with fixed opacities, then the badge', () => {
    const step = 100;
    const rigged = rig();
    frame(rigged, planOf(play({ time: 10 * step + 30, ghost: { step, speed: 8 } })));
    const [blend] = callsOf('blend');
    expect(GHOSTS).toBe(4);
    // The oldest ghost opaque, the other ghosts half, the newest picture 0.6.
    expect(blend!.alphas).toEqual([1, 0.5, 0.5, 0.5, 0.6]);
    expect((blend!.textures as unknown[]).length).toBe(GHOSTS + 1);
    expect(blend).toMatchObject({ clear: 'black', target: { texture: 'blend:0' } });
    expect(callsOf('overlay')[0]).toMatchObject({ value: { speed: 8, time: 10 * step + 30 } });
    // The badge is drawn over the blend, and the blend is what is laid on the canvas.
    expect(callsOf('draw')[0]).toMatchObject({
      display: { name: 'overlay' },
      target: { texture: 'blend:0' },
    });
    expect(callsOf('drawTexture')[0]).toMatchObject({
      texture: { texture: 'blend:0' },
      opacity: 1,
    });
  });

  it('has fewer ghosts at the start of the fast-forward', () => {
    const rigged = rig();
    frame(rigged, planOf(play({ time: 130, ghost: { step: 100, speed: 8 } })));
    // Multiples 0 and 1 of the step: two pictures, and the newest.
    expect(callsOf('blend')[0]!.alphas).toEqual([1, 0.5, 0.6]);
  });

  it('draws each ghost once, into the slot of its multiple, and only the new one in the next frame', () => {
    const rigged = rig();
    frame(rigged, planOf(play({ time: 350, ghost: { step: 100, speed: 8 } })));
    const slots = (): string[] =>
      rigged.stages.map((stage) => (stage.target as { texture: string }).texture);
    expect(slots().filter((name) => name.startsWith('ghost:'))).toHaveLength(4);
    rigged.stages.length = 0;
    frame(rigged, planOf(play({ time: 380, ghost: { step: 100, speed: 8 } })));
    expect(slots().filter((name) => name.startsWith('ghost:'))).toEqual([]);
    frame(rigged, planOf(play({ time: 420, ghost: { step: 100, speed: 8 } })));
    expect(slots().filter((name) => name.startsWith('ghost:'))).toHaveLength(1);
  });
});

describe('covers and cards', () => {
  const cover = (extra: Record<string, unknown>): Layer =>
    ({ kind: 'cover', track: 0, placement: placement(), ...extra }) as Layer;

  it('dims with the black at the cover’s opacity and caps it at 1', () => {
    for (const [opacity, alpha] of [
      [0.7, 0.7],
      [3, 1],
    ] as const) {
      hoisted.calls.length = 0;
      const rigged = rig();
      frame(rigged, planOf(cover({ cover: { kind: 'black', opacity } })));
      expect(callsOf('drawMapped')).toHaveLength(1);
      expect(callsOf('drawMapped')[0]).toMatchObject({ alphas: [alpha], opacity: 1 });
    }
  });

  it('dims a time skip by its dimming and draws the card over it with the placement’s opacity', () => {
    const rigged = rig();
    const own = placement({ opacity: 0.6 });
    frame(
      rigged,
      planOf(
        cover({
          placement: own,
          cover: { kind: 'timeJump', dim: 0.4, skippedFrom: 1000, skippedTo: 5000, progress: 0.5 },
        }),
      ),
    );
    const drawn = callsOf('drawMapped');
    expect(drawn.map((call) => (call.contents as string[]).length)).toEqual([1, 1]);
    expect(drawn[1]!.contents).toEqual(['overlay']);
    expect(drawn[0]).toMatchObject({ alphas: [0.4], opacity: 0.6 });
    expect(callsOf('overlay')[0]).toMatchObject({
      value: { skippedFrom: 1000, skippedTo: 5000, progress: 0.5 },
    });
    // On black, first.
    expect(hoisted.calls[0]).toMatchObject({ op: 'clearBlack' });
  });

  it('crops a cover and a card by the whole frame', () => {
    const own = placement({ crop: [0.25, 0, 0, 0.5], scale: 0.5 });
    const rigged = rig();
    frame(rigged, planOf(cover({ placement: own, cover: { kind: 'black', opacity: 1 } })));
    expect(callsOf('drawMapped')[0]).toMatchObject({
      crop: croppedBox(FRAME, own.crop, PER),
      map: placementMap(own, [960, 540], PER),
    });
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
    expect(() => frame(rigged, planOf(fail()))).toThrow(/WebGL context was lost/);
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
    frame(
      rigged,
      planOf(element('hud', { data: { kind: 'live', play: 3, hud: { opacity: 1, carry: null } } })),
    );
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

  it('draws what waits at the end when there is no health bar', () => {
    const rigged = rig({}, ['under-a']);
    frame(rigged, planOf(element('under-a')));
    expect(callsOf('drawMapped').flatMap((call) => call.contents as string[])).toEqual([
      'under-a:under',
      'under-a:front',
    ]);
  });

  it('starts an element fresh only when it was not in the previous frame', () => {
    const rigged = rig({}, ['hud']);
    frame(rigged, planOf(element('hud')));
    frame(rigged, planOf(element('hud')));
    expect(rigged.resets).toEqual(['hud']);
    // Out of a frame, then back in.
    frame(rigged, planOf());
    frame(rigged, planOf(element('hud')));
    expect(rigged.resets).toEqual(['hud', 'hud']);
  });

  it('goes on with an element across a frame that reads the play and one that reads the result', () => {
    const rigged = rig({}, ['hud']);
    const live = element('hud', {
      data: { kind: 'live', play: 0, hud: { opacity: 1, carry: null } },
    });
    frame(rigged, planOf(play(), live));
    frame(rigged, planOf(element('hud')));
    expect(rigged.resets).toEqual(['hud']);
  });

  it('starts every element fresh after a restart', () => {
    const rigged = rig({}, ['hud']);
    frame(rigged, planOf(element('hud')));
    rigged.compositor.restart();
    frame(rigged, planOf(element('hud')));
    expect(rigged.resets).toEqual(['hud', 'hud']);
  });

  it('goes through an element in a dry frame without drawing it, and counts it as there', () => {
    const rigged = rig({}, ['hud']);
    frame(rigged, planOf(element('hud')), true);
    expect(hoisted.calls).toEqual([]);
    frame(rigged, planOf(element('hud')));
    expect(rigged.resets).toEqual(['hud']);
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
  it('draws a scene card over the whole frame, cropped by the frame', () => {
    const own = placement({ crop: [0, 0.5, 0, 0], opacity: 0.9 });
    const view = { display: { name: 'card' }, update: vi.fn() };
    const rigged = rig({
      scenes: new Map([['playerCard', view]]) as unknown as CompositorInput['scenes'],
    });
    const layer = {
      kind: 'scene',
      clipId: 's',
      track: 0,
      scene: 'playerCard',
      sceneTime: 200,
      sceneDuration: 1500,
      placement: own,
      mix: 0.5,
      settle: 0.25,
      edges: { entrance: false, exit: true },
    } as Layer;
    frame(rigged, planOf(layer));
    // The view is told how far the background has settled, to the play's dimming, and which of
    // the card's own entrance and exit play.
    expect(view.update).toHaveBeenCalledWith(200, 1500, {
      edges: { entrance: false, exit: true },
      settle: 0.25,
      playDim: 0.8,
    });
    // The card's opacity is the clip's times the transition's.
    expect(callsOf('drawMapped')[0]).toMatchObject({
      contents: ['card'],
      opacity: 0.9 * 0.5,
      map: placementMap(own, [960, 540], PER),
      crop: croppedBox(FRAME, own.crop, PER),
    });
  });
});

describe('the fade to black at the ends of a range', () => {
  it('lays black at that opacity over the whole finished frame, after every layer', () => {
    const rigged = rig({}, ['hud']);
    frame(rigged, fadingPlan(0.4, play(), element('hud')));
    const draws = callsOf('drawMapped');
    expect(draws).toHaveLength(2);
    // The last draw is the black, over the frame as a whole: no transform, no crop.
    expect(draws[1]).toMatchObject({
      alphas: [0.4],
      map: IDENTITY,
      opacity: 1,
      crop: null,
      target: null,
    });
    expect(draws[0]).toMatchObject({ contents: ['hud:front'] });
  });

  it('is black alone over an empty frame, and draws into the target the frame is composed on', () => {
    const rigged = rig();
    rigged.compositor.beginFrame();
    const target = { texture: 'frame' } as never;
    rigged.compositor.compose(fadingPlan(1), 0, target, false);
    rigged.compositor.endFrame();
    expect(hoisted.calls.map((call) => call.op)).toEqual(['clearBlack', 'drawMapped']);
    expect(callsOf('drawMapped')[0]).toMatchObject({ alphas: [1], target });
  });

  it('draws nothing without a fade, and nothing in a frame that is only gone through', () => {
    const none = rig();
    frame(none, planOf(play()));
    expect(hoisted.calls).toEqual([]);
    const dry = rig();
    frame(dry, fadingPlan(0.5, play()), true);
    expect(hoisted.calls).toEqual([]);
  });
});

describe('the clips fades', () => {
  it('draws a clip faded in its placement’s opacity, a cover or a card as well', () => {
    const rigged = rig({}, ['hud']);
    const faded = placement({ opacity: 0.25 });
    frame(
      rigged,
      planOf(play({ placement: faded }), element('hud', { placement: faded }), {
        kind: 'cover',
        track: 0,
        placement: faded,
        cover: { kind: 'black', opacity: 1 },
      } as Layer),
    );
    expect(callsOf('drawTexture')[0]).toMatchObject({ opacity: 0.25 });
    expect(callsOf('drawMapped').map((call) => call.opacity)).toEqual([0.25, 0.25]);
  });
});
