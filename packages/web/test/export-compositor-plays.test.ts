/** The compositor with two plays: what is of each is drawn from its own renderers, playbacks and facts. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PLAYFIELD_SEED, PerPlay } from '@ord/core/edit';
import type { FrameAdvance, FramePlan, Layer, PlayNumber } from '@ord/core/edit';
import { gameplay, videoTrack } from '../../core/test/edit-fixtures.ts';
import { Compositor } from '../src/export/compose/compositor.ts';
import type { CompositorInput } from '../src/export/compose/compositor.ts';
import { UndrawnLog } from '../src/render/pack/undrawn.ts';
import { ShotPool } from '../src/export/compose/shot-pool.ts';
import type { Shot } from '../src/export/compose/shot-pool.ts';

vi.mock('../src/export/compose/draw-kit.ts', () => ({
  DrawKit: class {
    texture = (name: string) => ({ name });
    clearBlack(): void {}
    clearTransparent(): void {}
    draw(): void {}
    drawMapped(): void {}
    drawTexture(): void {}
    destroy(): void {}
  },
}));
vi.mock('../src/export/compose/offline-card.ts', () => ({ OfflineCard: class {} }));
const rested = vi.hoisted((): boolean[] => []);
vi.mock('../src/scenes/failure-effect.ts', () => ({
  createFailureEffect: () => ({
    display: {},
    update(play: { alpha: number }, _progress: number, _frame: unknown, rests: boolean) {
      play.alpha = 0.5;
      rested.push(rests);
    },
    destroy() {},
  }),
}));

const PLACEMENT = {
  rect: null,
  position: [0, 0],
  scale: 1,
  rotation: 0,
  opacity: 1,
  crop: [0, 0, 0, 0],
};
const { look } = DEFAULT_PLAYFIELD_SEED;
const own = (play: PlayNumber) => (play === 1 ? {} : { play });

const played = (play: PlayNumber, session: string, time: number): Layer =>
  ({ kind: 'play', session, ...own(play), time, look, placement: PLACEMENT }) as Layer;
const failing = (play: PlayNumber, progress: number): Layer =>
  ({ kind: 'fail', clipId: `f${play}`, ...own(play), progress, placement: PLACEMENT }) as Layer;
const shows = (play: PlayNumber, data: object, type = 'pp'): Layer =>
  ({
    kind: 'element',
    clipId: `e${play}`,
    ...own(play),
    look: 'same',
    type,
    anchor: 'auto',
    placement: PLACEMENT,
    clock: 0,
    offline: null,
    data,
  }) as unknown as Layer;
const planOf = (...layers: Layer[]): FramePlan => ({ layers, durationMs: 10_000 });

/** What was asked of either play's own, in order. */
let done: string[];

function gameOf(name: string) {
  const playPicture = { y: 0, alpha: 1 };
  return {
    contextLost: false,
    pixiRenderer: {},
    playPicture,
    setPlayLook() {},
    setPlayfield() {},
    trackShot: (_: unknown, shot: number) => void done.push(`${name} track ${shot}`),
    drawTo: (_: unknown, _target: unknown, { shot }: { shot: number }) =>
      void done.push(`${name} draw ${shot}${playPicture.alpha === 1 ? '' : ' failing'}`),
  };
}

const elementsOf = (name: string) => ({
  has: () => true,
  box: () => ({ x: 0, y: 0, width: 10, height: 10 }),
  styleOf: () => 'style',
  textLines: () => null,
  failureOf: () => null,
  show: (_: string, _rect: unknown, _anchor: string, state: object, time: number) => {
    done.push(`${name} shows ${JSON.stringify(state)} at ${time}`);
    return { under: null, front: {} };
  },
});

const factsOf = (end: number, failTime: number | null) => ({
  play: { start: 0, end, failTime, clockRate: 1 },
});

const skinned = (id: string, skinId: string, play: PlayNumber) => ({
  ...gameplay(id, 0, 0, 1000),
  look: { ...look, skinId },
  ...own(play),
});

function compositor(): Compositor {
  const pair = <T>(first: T, second: T) => new PerPlay(first, [[2, second]]);
  const games = [gameOf('A'), gameOf('B')].map((host) => ({ host, of: () => host }));
  return new Compositor({
    games: pair(games[0]!, games[1]!),
    timeline: {
      others: [{ play: 2 }],
      video: [
        videoTrack('one', [skinned('g1', 'imported:one', 1)]),
        videoTrack('two', [skinned('g2', 'imported:two', 2)]),
        { clips: [1, 2].map((play) => ({ kind: 'fail', id: `f${play}`, duration: 1000 })) },
      ],
    },
    facts: pair(factsOf(60_000, 20_000), factsOf(40_000, 30_000)),
    size: { width: 960, height: 540 },
    makeShot: (index: number, play: PlayNumber) => ({
      session: {
        prepare: (time: number) => void done.push(`play ${play} from ${time}`),
        begin() {},
        update() {},
        advance() {},
        stop() {},
      },
      music: { set() {} },
      captured: { frame: { hud: { of: play } }, notifications: [] },
      index,
      time: Number.NaN,
    }),
    scenes: new Map(),
    storyboard: null,
    elements: pair(elementsOf('A'), elementsOf('B')),
    undrawn: new UndrawnLog(),
    results: pair({ result: 1 }, { result: 2 }),
    resolvedRects: new Map(),
  } as unknown as CompositorInput);
}

function frames(drawn: Compositor, ...plans: FramePlan[]): string[] {
  for (const plan of plans) {
    done = [];
    drawn.beginFrame();
    drawn.compose(plan, 0, null);
    drawn.endFrame();
  }
  return done;
}

beforeEach(() => {
  done = [];
});

describe('a frame of two plays', () => {
  it('draws each with its own renderer, from a playback of its own', () => {
    expect(frames(compositor(), planOf(played(1, 'a', 100), played(2, 'b', 200)))).toEqual([
      'play 1 from 100',
      'play 2 from 200',
      'A draw 0',
      'B draw 1',
    ]);
  });

  it('never goes on with the other play’s playback', () => {
    const drawn = compositor();
    const [one, two] = [played(1, 'a', 100), played(2, 'b', 200)];
    frames(drawn, planOf(one), planOf());
    expect(frames(drawn, planOf(two))).toEqual(['play 2 from 200', 'B draw 1']);
    expect(frames(drawn, planOf(), planOf(played(1, 'c', 300)))).toEqual([
      'play 1 from 300',
      'A draw 0',
    ]);
    expect(drawn.sessions).toBe(2);
  });

  it('shows each failure from the time its own play failed, sinking its own picture', () => {
    rested.length = 0;
    expect(frames(compositor(), planOf(failing(1, 0), failing(2, 0)))).toEqual([
      'play 1 from 20000',
      'A draw 0 failing',
      'play 2 from 30000',
      'B draw 1 failing',
    ]);
    expect(rested).toEqual([true, true]);
  });

  it('shows in an element the state and the result of its own play', () => {
    const drawn = compositor();
    const at = (play: PlayNumber, session: string) =>
      shows(play, { kind: 'replay', session, ...own(play), time: 500 });
    expect(frames(drawn, planOf(at(1, 'a'), at(2, 'b'))).slice(2)).toEqual([
      'A shows {"of":1} at 500',
      'B shows {"of":2} at 500',
    ]);
    const result = { kind: 'result' };
    // JSON writes a time without an end as null: the numbers of a result do not glide.
    expect(frames(drawn, planOf(shows(1, result), shows(2, result)))).toEqual([
      'A shows {"result":1,"glideTime":null} at 60000',
      'B shows {"result":2,"glideTime":null} at 40000',
    ]);
  });

  it('tells an element of one play where its numbers glide once the play has ended', () => {
    const data = { kind: 'replay', session: 'a', time: 500, glideTime: 510 };
    expect(frames(compositor(), planOf(shows(1, data))).at(-1)).toBe(
      'A shows {"of":1,"glideTime":510} at 500',
    );
  });

  it('hands a comparison both plays in the order of its sides, each where its numbers glide', () => {
    const drawn = compositor();
    const of = (play: PlayNumber, session: string, time: number) => ({
      kind: 'replay',
      session,
      ...own(play),
      time,
      glideTime: 510,
    });
    const [one, two] = [of(1, 'a', 500), of(2, 'b', 400)];
    const versus = (data: object, sides: object[]) =>
      ({ ...shows(1, data, 'comparison'), sides }) as unknown as Layer;
    expect(frames(drawn, planOf(versus(one, [one, two])))).toEqual([
      'play 1 from 500',
      'play 2 from 400',
      'A shows {"of":1,"glideTime":510,"sides":{"left":{"state":{"of":1},"glideTime":510},"right":{"state":{"of":2},"glideTime":510}}} at 500',
    ]);
    expect(frames(drawn, planOf(versus(one, [two, one]))).at(-1)).toBe(
      'A shows {"of":1,"glideTime":510,"sides":{"left":{"state":{"of":2},"glideTime":510},"right":{"state":{"of":1},"glideTime":510}}} at 500',
    );
    const result = { kind: 'result' };
    // JSON writes a time without an end as null: the numbers of a result do not glide.
    expect(frames(drawn, planOf(versus(result, [result, { ...result, play: 2 }])))).toEqual([
      'A shows {"result":1,"glideTime":null,"sides":{"left":{"state":{"result":1},"glideTime":null},"right":{"state":{"result":2},"glideTime":null}}} at 60000',
    ]);
  });

  it('writes in a text the skin its own play is drawn in', () => {
    const result = { kind: 'result' };
    const other = { ...look, skinId: 'imported:drawn' };
    const texts = [shows(1, result, 'text'), shows(2, result, 'text')];
    const skinsOf = (lines: string[]) =>
      lines.flatMap((line) => /"skinId":"([^"]+)"/.exec(line)?.slice(1) ?? []);
    expect(skinsOf(frames(compositor(), planOf(...texts)))).toEqual([
      'imported:one',
      'imported:two',
    ]);
    const front = { ...played(1, 'a', 100), look: other } as Layer;
    expect(skinsOf(frames(compositor(), planOf(played(2, 'b', 100), front, ...texts)))).toEqual([
      'imported:drawn',
      look.skinId,
    ]);
  });

  it('goes through a frame with each play’s own, as drawing it does', () => {
    const drawn = compositor();
    const step: FrameAdvance = {
      reads: [
        { session: 'a', time: 100 },
        { session: 'b', play: 2, time: 200 },
      ],
      stages: [
        { kind: 'play', session: 'a', look, rect: null },
        { kind: 'play', session: 'b', play: 2, look, rect: null },
        { kind: 'fail', clipId: 'f2', play: 2, progress: 0, rect: null },
      ],
    };
    drawn.beginFrame();
    drawn.advanceFrame(step, 0);
    drawn.endFrame();
    expect(done).toEqual([
      'play 1 from 100',
      'play 2 from 200',
      'A track 0',
      'B track 1',
      'play 2 from 30000',
      'B track 2',
    ]);
  });
});

describe('the pool of playbacks', () => {
  it('gives a playback back to its own play only, each with an index no other has', () => {
    const made: PlayNumber[] = [];
    const pool = new ShotPool((index, play) => {
      made.push(play);
      return { index, time: 0 } as unknown as Shot;
    });
    const frame = (...uses: [string, PlayNumber][]): number[] => {
      pool.beginFrame();
      const given = uses.map(([key, play]) => pool.use(key, play).shot.index);
      pool.endFrame();
      return given;
    };
    expect(frame(['a', 1], ['b', 2])).toEqual([0, 1]);
    expect(frame()).toEqual([]);
    expect(frame(['c', 2], ['d', 2], ['e', 1])).toEqual([1, 2, 0]);
    pool.restart();
    expect(frame(['f', 1], ['g', 2], ['h', 1])).toEqual([0, 2, 3]);
    expect(made).toEqual([1, 2, 2, 1]);
  });
});
