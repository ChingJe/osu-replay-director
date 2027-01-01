import { afterEach, describe, expect, it, vi } from 'vitest';
import { frameKeysOf } from '@ord/core';
import type { FrameKeys } from '@ord/core';
import { FramePlanner } from '@ord/core/edit';
import type { EditTimeline, PlanInput } from '@ord/core/edit';
import { createPace, goThrough, resumeFrom, warmUpStartPaced } from '../src/export/warm-up.ts';
import type { LoopControl } from '../src/export/warm-up.ts';

/** Frames whose keys are `keys`, with no knowledge of runs: the search looks at every frame. */
function everyFrame(keys: (frame: number) => ReadonlySet<string>): FrameKeys {
  return { keysAt: keys, runFrom: (frame) => frame };
}

/** The search with no pacing and no stopping. */
function warmUpStart(
  index: number,
  frames: FrameKeys | ((frame: number) => ReadonlySet<string>),
  limit: number = Number.POSITIVE_INFINITY,
): Promise<number | null> {
  return warmUpStartPaced(
    index,
    typeof frames === 'function' ? everyFrame(frames) : frames,
    limit,
    {
      pace: () => null,
      stop: () => false,
    },
  );
}

describe('warmUpStart', () => {
  /** A play in frames 3 to 6 and another in 7 to 10. */
  function keysAt(frame: number): ReadonlySet<string> {
    if (frame < 3 || frame > 10) return new Set();
    return new Set([frame < 7 ? 'session:a' : 'session:b']);
  }

  it('reaches back through the frames a playback went on over', async () => {
    expect(await warmUpStart(9, keysAt)).toBe(7);
    expect(await warmUpStart(7, keysAt)).toBe(7);
    expect(await warmUpStart(5, keysAt)).toBe(3);
  });

  it('starts at the frame itself when nothing was in the frame before', async () => {
    expect(await warmUpStart(3, keysAt)).toBe(3);
    expect(await warmUpStart(0, keysAt)).toBe(0);
  });

  it('goes back as far as the longest run, and no further than the earliest run needs', async () => {
    const keys = (frame: number): ReadonlySet<string> => new Set(frame >= 8 ? ['a', 'b'] : ['a']);
    // `b` began at 8 but `a` has been there since the start.
    expect(await warmUpStart(10, keys)).toBe(0);
    expect(await warmUpStart(10, (frame) => new Set(frame >= 8 ? ['b'] : []))).toBe(8);
  });

  describe('with runs of frames that have the same keys', () => {
    /** A random sequence of runs: each run has its own random set of the keys a to d. */
    function sequence(
      seed: number,
      frames: number,
    ): { keys: ReadonlySet<string>[]; runStart: number[] } {
      let state = seed;
      const next = (): number => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 2 ** 32;
      };
      const keys: ReadonlySet<string>[] = [];
      const runStart: number[] = [];
      while (keys.length < frames) {
        const run = new Set(['a', 'b', 'c', 'd'].filter(() => next() < 0.7));
        const length = 1 + Math.floor(next() * 40);
        const first = keys.length;
        for (let i = 0; i < length && keys.length < frames; i++) {
          keys.push(run);
          runStart.push(first);
        }
      }
      return { keys, runStart };
    }

    it('finds the start the frame by frame search finds, for every frame and limit', async () => {
      for (let seed = 1; seed <= 30; seed++) {
        const { keys, runStart } = sequence(seed, 300);
        const whole: FrameKeys = {
          keysAt: (frame) => keys[frame]!,
          runFrom: (frame, floor) => Math.max(floor, runStart[frame]!),
        };
        const plain = everyFrame((frame) => keys[frame]!);
        for (let index = 0; index < 300; index += 7) {
          for (const limit of [Number.POSITIVE_INFINITY, 0, 1, 5, 40, 150]) {
            expect(await warmUpStart(index, whole, limit)).toBe(
              await warmUpStart(index, plain, limit),
            );
          }
        }
      }
    });

    it('looks at a run once, not at each of its frames', async () => {
      const looked: number[] = [];
      const frames: FrameKeys = {
        keysAt: (frame) => {
          looked.push(frame);
          return new Set(['a']);
        },
        runFrom: (_frame, floor) => floor,
      };
      expect(await warmUpStart(5000, frames)).toBe(0);
      expect(looked).toEqual([5000, 4999]);
    });
  });
});

/** A control that never asks to wait and never stops, with what it was told recorded. */
function control(overrides: Partial<LoopControl> = {}): LoopControl & { told: number[] } {
  const told: number[] = [];
  return {
    pace: () => null,
    stop: () => false,
    progress: (done, total) => void told.push(done / total),
    ...overrides,
    told,
  };
}

describe('the search over the frames of a time line', () => {
  const clip = (fields: Record<string, unknown>) => ({
    disabled: false,
    transform: { rect: null },
    ...fields,
  });
  const play = (id: string, start: number, inPoint: number, length: number) =>
    clip({ id, kind: 'playfield', start, inPoint, outPoint: inPoint + length });
  const track = (id: string, clips: unknown[], transitions: unknown[] = []) => ({
    id,
    kind: 'video',
    disabled: false,
    clips,
    transitions,
  });
  /** Two plays joined by a dissolve and a dip, a gap, a card; a HUD over a part, a failure effect. */
  const timeline = {
    clockRate: 1,
    playExtent: { start: 0, end: 100_000 },
    video: [
      track(
        'main',
        [
          play('a', 0, 5000, 20_000),
          play('b', 20_000, 45_000, 20_000),
          play('c', 40_000, 45_000, 10_000),
          clip({
            id: 'card',
            kind: 'scene',
            start: 60_000,
            duration: 5000,
            scene: 'playerCard',
            options: {},
          }),
          clip({ id: 'fx', kind: 'fail', start: 70_000, duration: 1500 }),
        ],
        [
          {
            id: 'x1',
            kind: 'crossDissolve',
            durationMs: 1500,
            at: { edge: 'join', left: 'a', right: 'b', align: 'center' },
          },
          {
            id: 'x2',
            kind: 'dipToBlack',
            durationMs: 2000,
            at: { edge: 'join', left: 'b', right: 'c', align: 'end' },
          },
          { id: 'x3', kind: 'dipToBlack', durationMs: 900, at: { edge: 'end', clip: 'c' } },
        ],
      ),
      track('hud', [
        clip({
          id: 'h',
          kind: 'element',
          elementId: 'score',
          start: 25_000,
          duration: 20_000,
          replay: { inPoint: 50_000 },
          media: { inPoint: 0, speed: 1 },
        }),
        clip({
          id: 'r',
          kind: 'element',
          elementId: 'score',
          start: 62_000,
          duration: 2000,
          replay: null,
          media: { inPoint: 0, speed: 1 },
        }),
      ]),
    ],
  } as unknown as EditTimeline;

  for (const fps of [30, 60]) {
    it(`starts where the frame by frame search does, at ${fps} fps`, async () => {
      const input = {
        timeline,
        facts: { first: {}, others: [] },
        frameMs: 1000 / fps,
        preview: false,
        elements: new Map([['score', { type: 'score', asset: null }]]),
      } as unknown as PlanInput;
      const planner = new FramePlanner(input);
      const frames = Math.ceil((75_000 * fps) / 1000);
      const whole = frameKeysOf(planner, fps);
      const plain = everyFrame(whole.keysAt);
      let skipped = 0;
      for (let index = 0; index < frames; index += 13) {
        for (const limit of [Number.POSITIVE_INFINITY, 3, 90, 1500]) {
          const found = await warmUpStart(index, whole, limit);
          expect(found, `frame ${index}, limit ${limit}`).toBe(
            await warmUpStart(index, plain, limit),
          );
          if (limit === Number.POSITIVE_INFINITY) skipped += index - found!;
        }
      }
      // Some of the frames were reached back through, so the runs were used.
      expect(skipped).toBeGreaterThan(10_000);
    });
  }
});

describe('createPace', () => {
  it('asks to give the thread back once a slice of work has passed, and starts the next slice after', async () => {
    const clock = { t: 0 };
    let given = 0;
    const pace = createPace(
      8,
      () => clock.t,
      async () => {
        given++;
      },
    );
    clock.t = 7;
    expect(pace()).toBeNull();
    clock.t = 8;
    const wait = pace();
    expect(wait).not.toBeNull();
    await wait;
    expect(given).toBe(1);
    // A new slice began when the thread came back.
    clock.t = 12;
    expect(pace()).toBeNull();
    clock.t = 16;
    expect(pace()).not.toBeNull();
  });
});

describe('the default way to give the thread back', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is a message event, which waits behind the queued tasks, not scheduler.yield, which goes before them', async () => {
    const yielded = vi.fn(() => Promise.resolve());
    vi.stubGlobal('scheduler', { yield: yielded });
    const clock = { t: 0 };
    const pace = createPace(8, () => clock.t);
    clock.t = 10;
    const wait = pace();
    expect(wait).not.toBeNull();
    await wait;
    expect(yielded).not.toHaveBeenCalled();
  });
});

describe('goThrough', () => {
  it('goes through the frames in order and gives the thread back as it is asked to', async () => {
    const seen: number[] = [];
    let asked = 0;
    const waits: number[] = [];
    const reached = await goThrough(
      3,
      9,
      (frame) => void seen.push(frame),
      control({
        pace: () =>
          ++asked % 2 === 0 ? Promise.resolve().then(() => void waits.push(seen.length)) : null,
      }),
    );
    expect(reached).toBe(9);
    expect(seen).toEqual([3, 4, 5, 6, 7, 8]);
    // It waited after the 2nd, 4th and 6th frame.
    expect(waits).toEqual([2, 4, 6]);
  });

  it('stops as soon as the caller has moved on, also while it waited, and says where it got to', async () => {
    const seen: number[] = [];
    let moved = false;
    const reached = await goThrough(
      0,
      100,
      (frame) => void seen.push(frame),
      control({
        pace: () =>
          seen.length === 3
            ? Promise.resolve().then(() => {
                moved = true;
              })
            : null,
        stop: () => moved,
      }),
    );
    expect(seen).toEqual([0, 1, 2]);
    expect(reached).toBe(3);
  });

  it('asks whether the caller has moved on before each frame', async () => {
    let asked = 0;
    await goThrough(0, 7, () => {}, control({ stop: () => ++asked < 0 }));
    expect(asked).toBe(7);
  });

  it('tells how far it is whenever it gave the thread back, and that it is done', async () => {
    const told = control({ pace: () => Promise.resolve() });
    await goThrough(10, 14, () => {}, told);
    expect(told.told).toEqual([0.25, 0.5, 0.75, 1, 1]);
  });
});

describe('warmUpStartPaced', () => {
  const keys = everyFrame((frame) => new Set(frame >= 8 ? ['a', 'b'] : ['a']));

  it('finds the start the plain search finds, whatever the pace', async () => {
    const pace = createPace(
      0,
      () => 1,
      () => Promise.resolve(),
    );
    for (const index of [0, 5, 10, 40]) {
      expect(await warmUpStartPaced(index, keys, Number.POSITIVE_INFINITY, control({ pace }))).toBe(
        await warmUpStart(index, keys),
      );
    }
    expect(await warmUpStartPaced(10, keys, 3, control({ pace }))).toBe(
      await warmUpStart(10, keys, 3),
    );
  });

  it('gives up with null when the caller moves on, between two frames', async () => {
    let looked = 0;
    const found = await warmUpStartPaced(
      1000,
      everyFrame(() => {
        looked++;
        return new Set(['a']);
      }),
      Number.POSITIVE_INFINITY,
      control({ stop: () => looked >= 5 }),
    );
    expect(found).toBeNull();
    expect(looked).toBeLessThan(10);
  });
});

describe('resumeFrom', () => {
  const EXACT = Number.POSITIVE_INFINITY;

  it('goes on from the frame the playbacks are exactly at when the frame asked for is at or after it', () => {
    expect(resumeFrom(500, 900, EXACT)).toBe(500);
    expect(resumeFrom(500, 500, EXACT)).toBe(500);
    expect(resumeFrom(0, 3, EXACT)).toBe(0);
  });

  it('starts over for a frame before it, or from nowhere', () => {
    expect(resumeFrom(500, 499, EXACT)).toBeNull();
    expect(resumeFrom(null, 900, EXACT)).toBeNull();
  });

  it('goes on for a quick warm-up only when it is no longer than the warm-up it would make', () => {
    expect(resumeFrom(500, 590, 90)).toBe(500);
    expect(resumeFrom(500, 591, 90)).toBeNull();
  });
});
