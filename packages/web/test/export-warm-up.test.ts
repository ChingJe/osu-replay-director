import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Layer } from '@ord/core/edit';
import {
  continuingKeys,
  createPace,
  goThrough,
  resumeFrom,
  warmUpStartPaced,
} from '../src/export/warm-up.ts';
import type { LoopControl } from '../src/export/warm-up.ts';

/** Only the fields the keys read. */
function layer(fields: Record<string, unknown>): Layer {
  return fields as unknown as Layer;
}

describe('continuingKeys', () => {
  it('keys the plays by session, the failure effect by clip and every element by its id', () => {
    const keys = continuingKeys([
      layer({ kind: 'play', session: 'clip-a' }),
      layer({ kind: 'fail', clipId: 'fail-1' }),
      layer({ kind: 'element', elementId: 'combo', data: { kind: 'live' } }),
      layer({ kind: 'element', elementId: 'score', data: { kind: 'result' } }),
      layer({ kind: 'scene', clipId: 'card' }),
      layer({ kind: 'cover', track: 0 }),
    ]);
    expect([...keys].sort()).toEqual([
      'element:combo',
      'element:score',
      'session:clip-a',
      'session:fail:fail-1',
    ]);
  });
});

/** The search with no pacing and no stopping. */
function warmUpStart(
  index: number,
  keysAt: (frame: number) => ReadonlySet<string>,
  limit: number = Number.POSITIVE_INFINITY,
): Promise<number | null> {
  return warmUpStartPaced(index, keysAt, limit, { pace: () => null, stop: () => false });
}

describe('warmUpStart', () => {
  /** An element that reads the play in frames 3 to 6 and the result card in frames 7 to 10. */
  function keysAt(frame: number): ReadonlySet<string> {
    const element = layer({
      kind: 'element',
      elementId: 'combo',
      data: { kind: frame < 7 ? 'live' : 'result' },
    });
    if (frame < 3 || frame > 10) return new Set();
    return continuingKeys(frame < 7 ? [layer({ kind: 'play', session: 'p' }), element] : [element]);
  }

  it('reaches back through the frames an element went on over, whatever it read', async () => {
    // The element's run starts at frame 3, though inside the card it reads the result.
    expect(await warmUpStart(9, keysAt)).toBe(3);
    expect(await warmUpStart(7, keysAt)).toBe(3);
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

  it('tells how far it is whenever it gave the thread back, and that it is done', async () => {
    const told = control({ pace: () => Promise.resolve() });
    await goThrough(10, 14, () => {}, told);
    expect(told.told).toEqual([0.25, 0.5, 0.75, 1, 1]);
  });
});

describe('warmUpStartPaced', () => {
  const keys = (frame: number): ReadonlySet<string> => new Set(frame >= 8 ? ['a', 'b'] : ['a']);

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
      () => {
        looked++;
        return new Set(['a']);
      },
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
