import { describe, expect, it } from 'vitest';
import type { Placement } from '@ord/core/edit';
import {
  about,
  apply,
  croppedBox,
  IDENTITY,
  isRest,
  placedBox,
  placementMap,
  chain,
} from '../src/geometry/affine.ts';
import {
  MAX_NAME_CHARS,
  middleEllipsis,
  stripeSegments,
} from '../src/export/compose/offline-text.ts';
import { ShotPool } from '../src/export/compose/shot-pool.ts';
import type { Shot } from '../src/export/compose/shot-pool.ts';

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

function near(actual: readonly number[], expected: readonly number[], digits = 9): void {
  expect(actual).toHaveLength(expected.length);
  for (const [i, value] of actual.entries()) expect(value).toBeCloseTo(expected[i]!, digits);
}

describe('about', () => {
  it('scales and turns about the centre, then moves', () => {
    const map = about([100, 50], 2, 90, [10, -5]);
    // The centre stays (but for the move); a point one unit right of it goes two units down
    // (clockwise a quarter turn on a y-down screen, doubled).
    near(apply(map, [100, 50]), [110, 45]);
    near(apply(map, [101, 50]), [110, 47]);
    near(apply(map, [100, 51]), [108, 45]);
  });

  it('is exactly the identity at rest, with no rounding from the trigonometry', () => {
    expect(about([960, 540], 1, 0, [0, 0])).toEqual({ a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 });
    expect(chain(IDENTITY, about([3, 4], 1, 0, [0, 0]))).toEqual(IDENTITY);
  });

  it('composes in the order given: the first map, then the second', () => {
    const grow = about([0, 0], 2, 0, [0, 0]);
    const shift = about([0, 0], 1, 0, [10, 0]);
    near(apply(chain(grow, shift), [1, 1]), [12, 2]);
    near(apply(chain(shift, grow), [1, 1]), [22, 2]);
  });
});

describe('placementMap', () => {
  it('maps reference pixels of the plan to the frame’s pixels', () => {
    // A 2x frame (2160 high): the box centre (100, 100) and a 30-reference-pixel move.
    const map = placementMap(placement({ position: [30, 0] }), [100, 100], 2);
    near(apply(map, [200, 200]), [260, 200]);
  });

  it('applies the group’s map after the clip’s own, about the group’s pivot', () => {
    const own = placement({
      scale: 2,
      group: { pivot: [0, 0], position: [0, 0], scale: 0.5, rotation: 0 },
    });
    // Doubled about (10, 10), then halved about (0, 0): (12, 10) → (14, 10) → (7, 5).
    const map = placementMap(own, [10, 10], 1);
    near(apply(map, [12, 10]), [7, 5]);
  });

  it('turns clockwise, in degrees, at the group level too', () => {
    const grouped = placement({
      group: { pivot: [0, 0], position: [0, 0], scale: 1, rotation: 90 },
    });
    near(apply(placementMap(grouped, [0, 0], 1), [10, 0]), [0, 10]);
  });
});

describe('placedBox', () => {
  it('moves the box’s centre, scales its size and reports the turn, as the map draws it', () => {
    const box = { x: 100, y: 100, width: 200, height: 100 };
    const placed = placedBox(box, placement({ position: [30, -10], scale: 2, rotation: 90 }));
    near(
      [placed.rect.x, placed.rect.y, placed.rect.width, placed.rect.height, placed.rotation],
      [100 + 100 + 30 - 200, 150 - 10 - 100, 400, 200, 90],
    );
  });

  it('includes the group’s similarity about its pivot', () => {
    const box = { x: 0, y: 0, width: 20, height: 20 };
    const grouped = placement({
      group: { pivot: [0, 0], position: [5, 0], scale: 2, rotation: 0 },
    });
    // The centre (10, 10) doubles about (0, 0) to (20, 20), then moves by (5, 0).
    const placed = placedBox(box, grouped);
    near(
      [placed.rect.x, placed.rect.y, placed.rect.width, placed.rect.height],
      [25 - 20, 20 - 20, 40, 40],
    );
  });
});

describe('isRest and croppedBox', () => {
  it('knows a placement that draws as it would outside any transform', () => {
    expect(isRest(placement())).toBe(true);
    expect(isRest(placement({ opacity: 0.5 }))).toBe(true);
    for (const moved of [
      placement({ position: [1, 0] }),
      placement({ scale: 1.01 }),
      placement({ rotation: 0.1 }),
      placement({ crop: [0, 0, 0, 0.1] }),
      placement({ group: { pivot: [0, 0], position: [0, 0], scale: 1, rotation: 0 } }),
    ]) {
      expect(isRest(moved)).toBe(false);
    }
  });

  it('crops fractions of the box, in frame pixels', () => {
    const box = { x: 100, y: 200, width: 400, height: 300 };
    expect(croppedBox(box, [0, 0, 0, 0], 2)).toBeNull();
    expect(croppedBox(box, [0.25, 0.1, 0.25, 0.2], 2)).toEqual({
      x: (100 + 100) * 2,
      y: (200 + 30) * 2,
      width: 200 * 2,
      height: 210 * 2,
    });
    // Left, top, right, bottom: each from its own edge.
    expect(croppedBox(box, [0.5, 0, 0, 0], 1)).toEqual({ x: 300, y: 200, width: 200, height: 300 });
    expect(croppedBox(box, [0, 0.5, 0, 0], 1)).toEqual({ x: 100, y: 350, width: 400, height: 150 });
    expect(croppedBox(box, [0, 0, 0.5, 0], 1)).toEqual({ x: 100, y: 200, width: 200, height: 300 });
    expect(croppedBox(box, [0, 0, 0, 0.5], 1)).toEqual({ x: 100, y: 200, width: 400, height: 150 });
  });
});

describe('the offline card', () => {
  it('cuts a long file name in the middle and keeps a short one', () => {
    expect(middleEllipsis('hand-cam.mp4')).toBe('hand-cam.mp4');
    const long = `${'a'.repeat(40)}.webm`;
    const cut = middleEllipsis(long);
    expect([...cut]).toHaveLength(MAX_NAME_CHARS);
    // 36 characters in all: 18 from the start, the `…`, and 17 from the end.
    expect(cut).toBe(`${'a'.repeat(18)}…${'a'.repeat(12)}.webm`);
    expect(cut.startsWith('aaaa')).toBe(true);
    expect(cut.endsWith('.webm')).toBe(true);
    expect(cut).toContain('…');
    expect(middleEllipsis('x'.repeat(MAX_NAME_CHARS))).toBe('x'.repeat(MAX_NAME_CHARS));
  });

  it('counts characters, not code units, and never splits a pair', () => {
    const name = '🎵'.repeat(50);
    const cut = middleEllipsis(name);
    expect([...cut]).toHaveLength(MAX_NAME_CHARS);
    expect(cut.replaceAll('🎵', '').replaceAll('…', '')).toBe('');
  });

  it('draws stripes clipped to the box, the same ones every time', () => {
    const stripes = stripeSegments(200, 100);
    expect(stripes).toEqual(stripeSegments(200, 100));
    expect(stripes.length).toBeGreaterThan(3);
    for (const [from, to] of stripes) {
      for (const [x, y] of [from, to]) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(200);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(100);
      }
      // Each runs down and to the right at 45 degrees.
      expect(to[0] - from[0]).toBeCloseTo(to[1] - from[1], 9);
    }
  });
});

describe('ShotPool', () => {
  function pool(): ShotPool {
    return new ShotPool((index) => ({ index, time: 0 }) as unknown as Shot);
  }

  it('goes on with a session that was in the previous frame and starts any other fresh', () => {
    const shots = pool();
    shots.beginFrame();
    const first = shots.use('a');
    expect(first.fresh).toBe(true);
    expect(first.shot.time).toBeNaN();
    first.shot.time = 100;
    shots.endFrame();
    shots.beginFrame();
    const again = shots.use('a');
    expect(again.fresh).toBe(false);
    expect(again.shot).toBe(first.shot);
    expect(again.shot.time).toBe(100);
    // The same session twice in a frame is one shot.
    expect(shots.use('a').shot).toBe(first.shot);
    shots.endFrame();
  });

  it('makes no more playbacks than the most a frame holds, however sessions come and go', () => {
    const shots = pool();
    let seed = 11;
    const next = (limit: number): number => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % limit;
    };
    // 2,000 frames, each with up to 4 of 60 sessions (a time line that moves about, and a playhead
    // that jumps over it). A playback is kept a frame after its session leaves, so that it can go
    // on if the session comes back at once: at most two frames' worth are held, however long it runs.
    let busiest = 0;
    for (let frame = 0; frame < 2000; frame++) {
      shots.beginFrame();
      const keys = new Set<string>();
      for (let i = next(5); i > 0; i--) keys.add(`session-${next(60)}`);
      for (const key of keys) shots.use(key);
      busiest = Math.max(busiest, keys.size);
      shots.endFrame();
      if (next(50) === 0) shots.restart();
    }
    expect(shots.size).toBeLessThanOrEqual(2 * 4);
    expect(shots.size).toBeGreaterThanOrEqual(busiest);
  });

  it('frees a session that was left out of a frame, and starts it fresh when it returns', () => {
    const shots = pool();
    shots.beginFrame();
    const a = shots.use('a').shot;
    a.time = 5;
    shots.endFrame();
    shots.beginFrame();
    shots.endFrame();
    shots.beginFrame();
    const back = shots.use('a');
    expect(back.fresh).toBe(true);
    // The freed playback is reused, not made again, and starts from nothing.
    expect(back.shot).toBe(a);
    expect(back.shot.time).toBeNaN();
    expect(shots.size).toBe(1);
  });

  it('keeps one playback for each session at once and hands out their indices in order', () => {
    const shots = pool();
    shots.beginFrame();
    const used = ['a', 'b', 'c'].map((key) => shots.use(key).shot.index);
    expect(used).toEqual([0, 1, 2]);
    shots.endFrame();
    shots.beginFrame();
    // A new session while the others stay needs a new playback.
    expect(shots.use('d').shot.index).toBe(3);
    shots.use('a');
    shots.endFrame();
    // Only a and d were in that frame: b and c are free for the next sessions.
    shots.beginFrame();
    expect([shots.use('e').shot.index, shots.use('f').shot.index].sort()).toEqual([1, 2]);
  });

  it('starts everything fresh after a restart', () => {
    const shots = pool();
    shots.beginFrame();
    shots.use('a');
    shots.endFrame();
    shots.restart();
    shots.beginFrame();
    expect(shots.use('a').fresh).toBe(true);
  });
});
